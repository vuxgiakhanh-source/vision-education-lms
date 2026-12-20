from datetime import datetime, timedelta
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import sessionmaker

from app.core import clock
from app.core.config import settings
from app.core.enums.user_role import UserRole
from app.core.security import create_access_token
from app.database.database import get_session_factory
from app.main import app
from app.models.classroom import Class, ClassEnrollment
from app.models.schedule import ClassSession, SessionAttendance, SessionAbsence
from app.models.exam import Exam, ExamParticipant
from app.models.exam_attempt import ExamAttempt
from app.models.exam_paper import ExamAnswerKey, ExamPaper
from app.models.student import Student
from app.models.user import User

PROMOTION = "/teacher/classes/promotion"
MATERIALS = "/teacher/materials"
NOW = datetime(2027, 6, 10, 9)
PDF = b"%PDF-1.4 noi dung"


def auth(uid):
    return {"Authorization": "Bearer " + create_access_token({"id": uid}, timedelta(minutes=5))}


def test_leaderboard_exposes_only_released_class_results_without_names(api):
    client, factory = api
    start = NOW - timedelta(hours=2)
    with factory.begin() as db:
        db.add(ExamPaper(id=1, created_by=1, title="Test", kind="structured", structure={},
                         structure_hash="abc", created_at=start))
        db.flush()
        for exam_id, kind, release in [(1, "exam", NOW), (2, "homework", NOW), (3, "exam", NOW + timedelta(days=1))]:
            db.add(Exam(id=exam_id, title=f"Kỳ {exam_id}", kind=kind, created_by=1, status="published",
                        paper_id=1, created_at=start, opens_at=start, closes_at=NOW - timedelta(hours=1),
                        duration_minutes=30, results_visible_at=release))
            db.flush()
            for uid, score in [(2, 8), (5, 10)]:
                db.add(ExamParticipant(exam_id=exam_id, student_id=uid, class_id=1, added_via="class"))
                db.add(ExamAttempt(exam_id=exam_id, student_id=uid, started_at=start, deadline_at=start + timedelta(minutes=30),
                                   submitted_at=start + timedelta(minutes=10), status="submitted",
                                   score=score, max_score=10, answers={}))
    url = "/student/exams/leaderboard"
    assert client.get(url).status_code == 403
    data = client.get(url, headers=auth(2)).json()
    assert data["exams"] == [{"id": 1, "name": "Kỳ 1"}]
    assert data["rows"] == [
        {"rank": 1, "is_self": False, "seconds": 600, "score": 10.0},
        {"rank": 2, "is_self": True, "seconds": 600, "score": 8.0},
    ]
    assert client.get(url, headers=auth(3)).json()["rows"] == []
    assert client.get(url + "?exam_id=3", headers=auth(2)).json()["rows"] == []


def test_exam_topic_stats_require_answer_release_and_keep_labels_separate(api):
    client, factory = api
    start = NOW - timedelta(hours=2)
    with factory.begin() as db:
        db.add(ExamPaper(id=1, created_by=1, title="Test", kind="structured",
                         structure={"sections": [{"questions": [{"id": "1.1"}]}]},
                         structure_hash="abc", created_at=start))
        db.add(ExamAnswerKey(paper_id=1, key={"1.1": {"type": "multiple_choice", "correct": "A"}}, scoring={}))
        db.add(Exam(id=1, title="Kiểm tra", kind="exam", created_by=1, status="published", paper_id=1,
                    created_at=start, opens_at=start, closes_at=NOW - timedelta(hours=1),
                    duration_minutes=30, results_visible_at=NOW, show_correct_answers=False))
        db.add(ExamParticipant(exam_id=1, student_id=2, class_id=1, added_via="class"))
        db.add(ExamAttempt(exam_id=1, student_id=2, started_at=start, deadline_at=start + timedelta(minutes=30),
                           submitted_at=start + timedelta(minutes=10), status="submitted", score=10, max_score=10,
                           answers={"1.1": "A"}))
    labels = "/teacher/exams/papers/1/topics"
    body = {"topics": {"1.1": "  Hàm số "}, "previous_topics": {}}
    assert client.get(labels, headers=auth(2)).status_code == 403
    assert client.put(labels, json={"topics": {"wrong": "X"}, "previous_topics": {}}).status_code == 422
    assert client.put(labels, json=body).status_code == 204
    assert client.get(labels).json()["topics"] == {"1.1": "Hàm số"}
    assert client.put(labels, json={"topics": {}, "previous_topics": {}}).status_code == 409
    path = "/student/exams/topic-breakdown"
    assert client.get(path, headers=auth(2)).json() == []
    with factory.begin() as db:
        db.get(Exam, 1).show_correct_answers = True
    rows = client.get(path, headers=auth(2)).json()
    assert len(rows) == 1
    assert (rows[0]["name"], rows[0]["correct"], rows[0]["total"]) == ("Hàm số", 1, 1)
    assert client.get(path, headers=auth(3)).json() == []


@pytest.fixture
def api(sqlite_engine, monkeypatch, tmp_path):
    factory = sessionmaker(bind=sqlite_engine)
    with factory.begin() as db:
        for uid in range(1, 7):
            db.add(User(id=uid, full_name=f"HS {uid}", role=UserRole.TEACHER if uid == 1 else UserRole.STUDENT,
                        phone_number=str(uid), hashed_password="unused", must_change_password=False))
        db.flush()
        for uid, grade, withdrawn in [(2, 10, None), (3, 11, None), (4, 12, None), (5, 10, None), (6, 11, NOW)]:
            db.add(Student(user_id=uid, grade=grade, withdrawn_at=withdrawn))
        db.add(Class(id=1, name="10A", grade=10, default_capacity=5, starts_at=NOW - timedelta(days=90)))
        db.flush()
        db.add(ClassEnrollment(student_id=5, class_id=1, starts_at=NOW - timedelta(days=80)))
    monkeypatch.setattr(clock, "center_local_now", lambda: NOW)
    monkeypatch.setattr(settings, "material_storage_root", tmp_path / "materials")
    monkeypatch.setitem(app.dependency_overrides, get_session_factory, lambda: factory)
    with TestClient(app, headers=auth(1)) as client:
        yield client, factory


@pytest.mark.parametrize("status", ["open", "closed", "absent", "present"])
def test_ongoing_group_matches_individual(api, status):
    from app.modules.dashboard.student.attendance.router import get_student_attendance_service
    from app.modules.schedule.student.weekly.router import _read_overviews, _read_overview

    _, factory = api
    with factory.begin() as db:
        db.add(ClassSession(id=1, class_id=1, topic="A", teaching_week=1,
                            starts_at=NOW - timedelta(minutes=5), ends_at=NOW + timedelta(hours=1),
                            attendance_closed_at=NOW if status in ("closed", "absent") else None))
        db.flush()
        if status == "present":
            db.add(SessionAttendance(session_id=1, student_id=5))
        if status == "absent":
            db.add(SessionAbsence(session_id=1, student_id=5))
    with factory() as db:
        service = get_student_attendance_service(db)
        result = service.current_group({5})[5]
        assert result.lesson.state == status
        assert result == service.get_current(5)
    monday = NOW.date() - timedelta(days=NOW.weekday())
    assert _read_overviews(factory, {5}, monday)[5] == _read_overview(factory, 5, monday)


def test_private_question_versions(api):
    client, factory = api
    with factory.begin() as db:
        db.add(User(id=7, full_name="GV", role=UserRole.TEACHER, phone_number="7",
                    hashed_password="unused", must_change_password=False))
    base = "/teacher/questions"
    path = f"{base}/{uuid4()}"
    body = dict(grade="12", topic="A", level="Nhận biết", content="1+1", answer="2", version=0)
    assert client.put(path, json=body, headers=auth(2)).status_code == 403
    assert client.put(path, json=body).json()["version"] == 1
    assert client.put(path, json=body).json()["version"] == 1
    assert len(client.get(base).json()) == 1
    assert client.put(path, json=body, headers=auth(7)).status_code == 409
    assert client.get(base, headers=auth(7)).json() == []
    body.update(version=1, content="2+0")
    assert client.put(path, json=body, headers=auth(7)).status_code == 409
    assert client.put(path, json=body).json()["version"] == 2
    assert client.put(path, json=body).json()["version"] == 2
    assert client.put(path, json={**body, "version": 0}).status_code == 409
    assert client.put(path, json={**body, "content": "old"}).status_code == 409
    assert client.get(base).json()[0]["content"] == "2+0"


def test_teacher_can_create_a_paper_from_owned_questions(api):
    client, _ = api
    question_id = str(uuid4())
    question = dict(grade="12", topic="Đạo hàm", level="Nhận biết", content="Đạo hàm của 2x?", answer="2", version=0)
    assert client.put(f"/teacher/questions/{question_id}", json=question).status_code == 200
    url = "/teacher/questions/papers"
    request = {"title": "Đề từ kho", "client_key": str(uuid4()), "questions": [{"id": question_id, "version": 2}]}
    assert client.post(url, json=request).status_code == 409
    request["questions"][0]["version"] = 1
    assert client.post(url, json=request, headers=auth(2)).status_code == 403
    response = client.post(url, json=request)
    assert response.status_code == 201, response.text
    assert client.post(url, json=request).json() == response.json()
    paper_id = response.json()["paper_id"]
    assert response.json()["missing"] == []
    assert client.get(f"/teacher/exams/papers/{paper_id}/topics").json()["topics"] == {"1.1": "Đạo hàm"}
    question_url = f"/teacher/questions/{question_id}"
    assert client.delete(question_url + "?version=2").status_code == 409
    assert client.delete(question_url + "?version=1", headers=auth(2)).status_code == 403
    assert client.delete(question_url + "?version=1").status_code == 204
    assert client.get("/teacher/questions").json() == []
    assert client.get(f"/teacher/exams/papers/{paper_id}").json()["sections"][0]["questions"][0]["id"] == "1.1"


def selection(*ids, version=0):
    return {"students": [{"student_id": uid, "version": version} for uid in ids]}


def test_history_group_keeps_assignments_separate_and_replaces_moved_sessions(api):
    from app.modules.schedule.student.weekly.router import _read_weeks

    client, factory = api
    monday = datetime(2027, 5, 24)
    with factory.begin() as db:
        db.add(ClassSession(id=1, class_id=1, teaching_week=1, topic="Original",
                            starts_at=monday, ends_at=monday + timedelta(hours=1)))
    group = _read_weeks(factory, {2, 3, 5}, monday.date(), 2)
    assert group[2].my_session_ids == []
    assert group[3].sessions == []
    assert group[5].my_session_ids == [1]
    with factory.begin() as db:
        session = db.get(ClassSession, 1)
        session.starts_at += timedelta(days=7)
        session.ends_at += timedelta(days=7)
        session.topic = "Moved"
    assert not _read_weeks(factory, {5}, monday.date(), 1)[5].sessions
    response = client.get("/schedule/weekly", params={"week_start": monday.date(), "weeks": 2}, headers=auth(5))
    assert [row["topic"] for row in response.json()["sessions"]] == ["Moved"]
    with factory.begin() as db:
        db.get(ClassSession, 1).status = "cancelled"
    assert not _read_weeks(factory, {5}, monday.date(), 2)[5].sessions


def test_promotion_moves_one_grade_once_per_round(api, monkeypatch):
    client, factory = api
    assert client.get(PROMOTION, headers=auth(2)).status_code == 403
    assert client.post(PROMOTION, headers=auth(2), json=selection(2)).status_code == 403
    preview = client.get(PROMOTION).json()
    assert {s["student_id"]: (s["next_grade"], s["status"]) for s in preview["students"]} == {
        2: (11, "ready"), 3: (12, "ready"), 5: (11, "in_class"),
    }
    # Một em chưa hợp lệ thì không em nào được chuyển.
    blocked = client.post(PROMOTION, json=selection(2, 5))
    assert blocked.status_code == 409 and "1 học sinh đang thuộc lớp" in blocked.json()["detail"]
    for invalid in (selection(2, 6), selection(2, 999), selection(2, 2), selection(2, version=1)):
        assert client.post(PROMOTION, json=invalid).status_code == 409
    # Khối 12 không nằm trong danh sách; gửi thẳng vào API cũng không đổi gì.
    senior = client.post(PROMOTION, json=selection(2, 4))
    assert senior.status_code == 409 and "Kết thúc lớp" in senior.json()["detail"]
    with factory() as db:
        assert db.get(Student, 2).grade == 10
        assert (db.get(Student, 4).grade, db.get(Student, 4).withdrawn_at) == (12, None)

    assert client.post(PROMOTION, json=selection(2, 3)).json() == {"promoted": 2}
    assert client.post(PROMOTION, json=selection(2, 3)).status_code == 409
    # Tải lại trang rồi bấm lần nữa vẫn không lên hai khối trong cùng một đợt.
    monkeypatch.setattr(clock, "center_local_now", lambda: datetime(2027, 9, 5))
    assert {s["student_id"]: s["status"] for s in client.get(PROMOTION).json()["students"]} == {
        2: "promoted", 5: "in_class",
    }
    assert client.post(PROMOTION, json=selection(2, version=1)).status_code == 409
    with factory() as db:
        assert [db.get(Student, uid).grade for uid in (2, 3)] == [11, 12]
        assert db.get(Student, 2).promoted_at == NOW
    # Năm sau cô chuyển sớm hơn năm trước vẫn được: không có mốc tháng cố định.
    monkeypatch.setattr(clock, "center_local_now", lambda: datetime(2028, 4, 20))
    assert client.post(PROMOTION, json=selection(2, version=1)).json() == {"promoted": 1}


def test_promoted_student_starts_at_lesson_one_and_keeps_old_lessons(api, monkeypatch):
    client, factory = api
    old_days = [datetime(2027, 5, day, 18) for day in (10, 17, 24)]
    with factory.begin() as db:
        for week, day in enumerate(old_days, 1):
            db.add(ClassSession(id=week, class_id=1, teaching_week=week, topic=f"Bài {week} khối 10", starts_at=day,
                                ends_at=day + timedelta(hours=3), attendance_closed_at=day + timedelta(hours=4)))
            db.flush()
            db.add(SessionAttendance(session_id=week, student_id=5))
    assert client.put("/teacher/classes/1/end").status_code == 200
    assert client.post(PROMOTION, json=selection(5, version=1)).json() == {"promoted": 1}
    created = client.post("/teacher/classes", json={
        "title": "11A", "grade": 11, "capacity": 5, "first_date": "2027-06-14", "last_date": "2027-07-05",
        "weekly_slots": [{"weekday": 1, "shift": "evening"}],
    }).json()["id"]
    added = client.post(f"/teacher/classes/{created}/students", json={"students": [{"student_id": 5, "version": 2}]})
    assert added.status_code == 204

    def week(day):
        return client.get("/schedule/weekly", params={"week_start": day}, headers=auth(5)).json()

    # Khối mới tính từ buổi 1, dù khối cũ đã học tới buổi 3.
    first = week("2027-06-14")
    assert [(s["teaching_week"], s["id"] in first["my_session_ids"]) for s in first["sessions"]] == [(1, True)]
    # Lịch, điểm danh và danh sách lớp của khối cũ vẫn xem lại được.
    old = week("2027-05-24")
    combined = client.get("/schedule/weekly", params={"week_start": "2027-05-26", "weeks": 4}, headers=auth(5))
    assert combined.status_code == 200
    separate = [old, week("2027-05-31"), week("2027-06-07"), first]
    for key in ("sessions", "my_session_ids", "transferred_session_ids"):
        assert combined.json()[key] == [item for part in separate for item in part[key]]
    assert client.get("/schedule/weekly", params={"week_start": "2027-05-24", "weeks": 9}, headers=auth(5)).status_code == 422
    assert [s["topic"] for s in old["sessions"]] == ["Bài 3 khối 10"] and old["my_session_ids"] == [3]
    history = client.get("/teacher/students/5/attendance").json()
    assert [s["session_id"] for s in history["sessions"]] == [3, 2, 1]
    assert [m["id"] for m in client.get("/teacher/classes/1/students").json()["members"]] == [5]


def test_promotion_resets_metrics_without_erasing_class_or_individual_history(api, monkeypatch):
    monkeypatch.setattr("app.modules.students.teacher.directory.service.center_local_now", lambda: NOW)
    monkeypatch.setattr("app.modules.students.teacher.enrollment.service.center_local_now", lambda: NOW)
    client, factory = api
    start = NOW - timedelta(days=5)
    with factory.begin() as db:
        db.add(ExamPaper(id=1, created_by=1, title="Paper", kind="structured", structure={}, structure_hash="abc", created_at=start))
        db.flush()
        for i in range(1, 4):
            day = start + timedelta(days=i)
            db.add(ClassSession(id=i, class_id=1, teaching_week=i, topic="Lesson", starts_at=day,
                                ends_at=day + timedelta(hours=1), attendance_closed_at=day + timedelta(hours=2)))
            db.add(Exam(id=i, title="Test", created_by=1, status="published", paper_id=1, created_at=start,
                        opens_at=start, closes_at=NOW+timedelta(days=1), duration_minutes=60))
            db.flush()
            db.add(SessionAbsence(session_id=i, student_id=5))
            db.add(ExamParticipant(exam_id=i, student_id=5, added_via="class" if i == 1 else "student",
                                   class_id=1 if i == 1 else None))
            if i < 3:
                db.add(ExamAttempt(exam_id=i, student_id=5, attempt_no=1, started_at=day, deadline_at=NOW,
                                   answers={}, score=3, max_score=10, status="submitted", submitted_at=day))

    def student():
        return next(row for row in client.get("/teacher/students").json() if row["id"] == 5)

    assert student()["attendance"]["absence_warning"] and student()["score_warning"]
    assert client.put("/teacher/classes/1/end").status_code == 200
    assert student()["needs_attention"]
    assert client.post(PROMOTION, json=selection(5, version=1)).json() == {"promoted": 1}
    row = student()
    assert row["attendance"] is None and row["average_score"] is None and not row["needs_attention"]
    assert client.get("/student/attendance/totals", headers=auth(5)).json() == {"present": 0, "absent": 0}
    history = client.get("/teacher/students/5/attendance").json()
    assert history["percent"] is None and len(history["sessions"]) == 3
    assert all(s["class_id"] == 1 and not s["current_grade"] for s in history["sessions"])
    results = client.get("/teacher/students/5/results").json()
    assert results["average"] is None and not results["needs_attention"]
    assert {a["class_id"] for a in results["attempts"]} == {1, None}
    for version, grade in enumerate((12, 11, 10, 11), start=2):
        change = dict(action="correct_grade", version=version, grade=grade, enrollment_id=None)
        assert client.post("/teacher/students/5/enrollment", json=change).status_code == 204
        row = student()
        assert row["attendance"] is None and row["average_score"] is None and not row["needs_attention"]
        assert client.get("/student/attendance/totals", headers=auth(5)).json() == {"present": 0, "absent": 0}
        history = client.get("/teacher/students/5/attendance").json()
        assert not history["absence_warning"] and len(history["sessions"]) == 3
        assert all(not s["current_grade"] for s in history["sessions"])
        results = client.get("/teacher/students/5/results").json()
        assert results["average"] is None and len(results["attempts"]) == 2
        old = client.get("/teacher/classes/1/students").json()["members"][0]
        assert old["attendance"]["absent"] == 3 and old["average_score"] == 3
        if grade != 12:
            assert client.post(PROMOTION, json=selection(5, version=version + 1)).status_code == 409
    with factory.begin() as db:
        db.add(ExamAttempt(exam_id=3, student_id=5, attempt_no=1, started_at=NOW, deadline_at=NOW+timedelta(hours=1),
                           answers={}, score=9, max_score=10, status="submitted", submitted_at=NOW))
    assert student()["average_score"] == 9
    old = client.get("/teacher/classes/1/students").json()["members"][0]
    assert old["attendance"]["absent"] == 3 and old["average_score"] == 3


def test_promotion_midweek_keeps_old_and_new_lessons_on_the_same_calendar(api, monkeypatch):
    client, factory = api
    monday = NOW - timedelta(days=3)
    old_lesson = monday.replace(hour=18)
    unrelated_new_lesson = (monday + timedelta(days=1)).replace(hour=18)
    unrelated_old_lesson = (NOW + timedelta(days=1)).replace(hour=18)
    with factory.begin() as db:
        db.add_all([
            Class(id=2, name="10B", grade=10, default_capacity=5, starts_at=old_lesson),
            Class(id=3, name="11B", grade=11, default_capacity=5, starts_at=old_lesson),
        ])
        db.flush()
        db.add_all([
            ClassSession(id=1, class_id=1, teaching_week=1, topic="Buổi 1 khối 10", starts_at=old_lesson,
                         ends_at=old_lesson + timedelta(hours=3), attendance_closed_at=old_lesson + timedelta(hours=4)),
            ClassSession(id=2, class_id=2, teaching_week=2, topic="Khối 10 sau khi chuyển", starts_at=unrelated_old_lesson,
                         ends_at=unrelated_old_lesson + timedelta(hours=3)),
            ClassSession(id=3, class_id=3, teaching_week=1, topic="Khối 11 trước khi chuyển", starts_at=unrelated_new_lesson,
                         ends_at=unrelated_new_lesson + timedelta(hours=3)),
        ])
        db.flush()
        db.add(SessionAttendance(session_id=1, student_id=5))

    assert client.put("/teacher/classes/1/end").status_code == 200
    assert client.post(PROMOTION, json=selection(5, version=1)).json() == {"promoted": 1}

    def week():
        response = client.get("/schedule/weekly", params={"week_start": monday.date().isoformat()}, headers=auth(5))
        assert response.status_code == 200
        return response.json()

    # The old lesson stays visible even before a new class is assigned.
    assert [lesson["id"] for lesson in week()["sessions"]] == [1]

    created = client.post("/teacher/classes", json={
        "title": "11A", "grade": 11, "capacity": 5, "first_date": NOW.date().isoformat(),
        "weekly_slots": [{"weekday": 4, "shift": "evening"}],
    })
    assert created.status_code == 201
    class_id = created.json()["id"]
    added = client.post(f"/teacher/classes/{class_id}/students", json=selection(5, version=2))
    assert added.status_code == 204

    def assert_both_lessons():
        response = week()
        sessions = response["sessions"]
        assert [(lesson["class_name"], lesson["teaching_week"]) for lesson in sessions] == [("10A", 1), ("11A", 1)]
        assert response["my_session_ids"] == [lesson["id"] for lesson in sessions]

    assert_both_lessons()
    monkeypatch.setattr(clock, "center_local_now", lambda: monday + timedelta(days=7))
    assert_both_lessons()
    history = client.get("/teacher/students/5/attendance").json()
    assert any(lesson["session_id"] == 1 and lesson["present"] for lesson in history["sessions"])
    assert [member["id"] for member in client.get("/teacher/classes/1/students").json()["members"]] == [5]

    # A later promotion replaces promoted_at, but the old enrollment periods still reconstruct this week.
    monkeypatch.setattr(clock, "center_local_now", lambda: NOW + timedelta(days=365))
    assert client.put(f"/teacher/classes/{class_id}/end").status_code == 200
    assert client.post(PROMOTION, json=selection(5, version=4)).json() == {"promoted": 1}
    assert_both_lessons()


def test_grade_12_shows_finished_after_the_class_ends(api, monkeypatch):
    client, factory = api
    # Hai module này import thẳng hàm giờ, nên phải thay riêng.
    for module in ("enrollment.service", "directory.service"):
        monkeypatch.setattr(f"app.modules.students.teacher.{module}.center_local_now", lambda: clock.center_local_now())
    with factory.begin() as db:
        db.add(User(id=7, full_name="HS 7", role=UserRole.STUDENT, phone_number="7", hashed_password="unused",
                    must_change_password=False))
        db.add_all(Class(id=uid, name=name, grade=12, default_capacity=5, starts_at=NOW - timedelta(days=90))
                   for uid, name in ((2, "12A"), (3, "12B")))
        db.flush()
        db.add(Student(user_id=7, grade=12))
        db.flush()
        # Em 4 học tới cuối; em 7 rời lớp trước khi lớp kết thúc.
        db.add(ClassEnrollment(student_id=4, class_id=2, starts_at=NOW - timedelta(days=80)))
        db.add(ClassEnrollment(student_id=7, class_id=2, starts_at=NOW - timedelta(days=80), ends_at=NOW - timedelta(days=9)))

    def finished():
        listed = {row["id"] for row in client.get("/teacher/students").json() if row["finished"]}
        assert listed == {uid for uid in (2, 4, 5, 7) if client.get(f"/teacher/students/{uid}/enrollment").json()["finished"]}
        return listed

    assert finished() == set()
    for class_id in (1, 2):
        assert client.put(f"/teacher/classes/{class_id}/end").status_code == 200
    assert finished() == {4}  # Em 5 khối 10 về Chưa xếp lớp.
    # Cô kết thúc lớp để gộp: xếp em sang lớp 12 khác thì em học tiếp bình thường.
    monkeypatch.setattr(clock, "center_local_now", lambda: NOW + timedelta(hours=1))
    added = client.post("/teacher/classes/3/students", json={"students": [{"student_id": 4, "version": 1}]})
    assert added.status_code == 204 and finished() == set()


def test_grade_12_finishes_at_effective_end_without_waiting_for_sweep(api, monkeypatch):
    client, factory = api
    for module in ("enrollment.service", "directory.service"):
        monkeypatch.setattr(f"app.modules.students.teacher.{module}.center_local_now", lambda: clock.center_local_now())

    deadline = NOW - timedelta(days=1)
    last_lesson_end = NOW + timedelta(hours=2)
    starts = NOW - timedelta(days=30)
    url = "/teacher/students/4/enrollment"
    with factory.begin() as db:
        db.add_all([Class(id=2, name="12A", grade=12, default_capacity=5, starts_at=starts, ends_at=deadline),
                    Class(id=3, name="12B", grade=12, default_capacity=5, starts_at=starts)])
        db.flush()
        db.add(ClassEnrollment(student_id=4, class_id=2, starts_at=starts))
        db.add_all([ClassSession(class_id=2, teaching_week=20, topic="Buổi cuối đã dời", starts_at=NOW,
                                ends_at=last_lesson_end, status="scheduled"),
                    ClassSession(class_id=2, teaching_week=21, topic="Buổi đã hủy", starts_at=NOW + timedelta(days=1),
                                ends_at=NOW + timedelta(days=1, hours=3), status="cancelled")])

    def directory_status():
        row = next(item for item in client.get("/teacher/students").json() if item["id"] == 4)
        return row["finished"], row["classroom_id"]

    assert directory_status() == (False, 2)
    assert client.get(url).json()["permanent"]["current_class"]["class_id"] == 2
    monkeypatch.setattr(clock, "center_local_now", lambda: last_lesson_end)
    assert directory_status() == (True, None)
    options = client.get(url).json()
    assert options["finished"] and options["permanent"]["current_class"] is None
    assert {row["class_id"] for row in options["permanent"]["options"]} == {3}
    assert 4 in {row["student_id"] for row in client.get("/teacher/classes/3/students").json()["candidates"]}
    with factory() as db:
        assert db.scalar(select(ClassEnrollment).where(ClassEnrollment.student_id == 4)).ends_at is None
        assert db.get(Student, 4).enrollment_version == 0

    assert client.post(url, json={"action": "assign", "version": 0, "enrollment_id": None, "class_id": 3}).status_code == 204
    assert directory_status() == (False, 3)
    with factory() as db:
        rows = db.scalars(select(ClassEnrollment).where(ClassEnrollment.student_id == 4)
                          .order_by(ClassEnrollment.id)).all()
        assert [(row.class_id, row.ends_at) for row in rows] == [(2, last_lesson_end), (3, None)]


def upload(client, content=PDF, name="Đạo hàm.pdf", headers=None, **fields):
    data = {"upload_id": str(uuid4()), "grade": "12", "kind": "lesson", **fields}
    return client.post(MATERIALS, data=data, files={"file": (name, content)}, headers=headers)


def stored(root):
    return [path for path in root.rglob("*") if path.is_file()]


def test_material_change_stream_tracks_only_successful_writes(api, monkeypatch):
    import json
    from app.core import changes

    client, _ = api
    monkeypatch.setattr(changes, "CHECKS", 1)

    def version():
        response = client.get("/changes/stream", headers=auth(4))
        assert response.status_code == 200
        assert response.headers["x-accel-buffering"] == "no"
        return json.loads(response.text.removeprefix("data: "))["materials"]

    initial = version()
    assert client.delete(MATERIALS + "/12", headers=auth(4)).status_code == 403
    assert version() == initial
    item = upload(client).json()
    url = f"{MATERIALS}/{item['id']}"
    added = version()
    assert added != initial
    assert client.put(url, json={"description": "new", "previous_description": "stale"}).status_code == 409
    assert version() == added
    assert client.put(url, json={"description": "new", "previous_description": item["description"]}).status_code == 204
    changed = version()
    assert changed != added
    assert client.delete(url).status_code == 204
    assert version() != changed


def test_changes_stream_keeps_personal_signals_private(api, monkeypatch):
    import json
    from app.core import changes

    client, _ = api
    monkeypatch.setattr(changes, "CHECKS", 1)

    def snapshot(uid):
        response = client.get("/changes/stream", headers=auth(uid))
        return json.loads(response.text.removeprefix("data: "))

    assert client.get("/changes/stream", headers={"Authorization": "Bearer invalid"}).status_code == 401
    changes.publish(changes.topics_for("/teacher/sessions/{session_id}/attendance/{student_id}/status", student="2"))
    changes.publish(changes.topics_for("/student/practice/attempts/{attempt_id}/submit", actor=3))
    changes.publish(changes.topics_for("/student/attendance/{session_id}/check-in", actor=3))
    changes.publish(changes.topics_for("/student/exams/{exam_id}/start"))
    teacher, student, other = snapshot(1), snapshot(2), snapshot(3)
    assert "personal" not in teacher and "practice" not in teacher
    assert teacher["monitor"] != "0" and "monitor" not in student
    assert student["personal"] != "0" and other["personal"] == "0"
    assert student["practice"] == "0" and other["practice"] != "0"
    assert student["attendance"] == "0" and other["attendance"] != "0" and "attendance" not in teacher
    assert not changes._subscribers
    assert changes.topics_for("/student/exams/attempts/{attempt_id}/answers") == ()
    assert changes.topics_for("/student/attendance/{session_id}/check-in") == ()
    assert changes.topics_for("/teacher/exams/papers", actor=1) == ("papers-1",)
    assert "papers-1" in changes.topics_for("/teacher/exams/{exam_id}/publish", actor=1)
    assert changes.topics_for("/teacher/exams/{exam_id}", actor=1) == ()
    permanent = changes.topics_for("/schedule/permanent-transfers", actor=2)
    assert set(permanent) == {"personal-2", "roster", "directory", "reports"}
    temporary = changes.topics_for("/schedule/temporary-transfers/{original_session_id}", actor=3)
    assert set(temporary) == {"personal-3", "directory", "reports"}


def test_material_lifecycle(api):
    client, _ = api
    uid = str(uuid4())
    first = upload(client, upload_id=uid, description=" Bài giảng ", teaching_week="3", topic="Đạo hàm", is_reference="true")
    assert first.status_code == 201
    item = first.json()
    assert (item["name"], item["description"], item["teaching_week"], item["topic"], item["is_reference"]) == (
        "Đạo hàm.pdf", "Bài giảng", 3, "Đạo hàm", True)
    assert item["size_bytes"] == len(PDF)
    # Gửi lại cùng mã không tạo bản thứ hai, cả trong DB lẫn trên đĩa.
    assert upload(client, upload_id=uid).json()["id"] == item["id"]
    assert len(stored(settings.material_storage_root)) == 1
    assert [row["id"] for row in client.get(MATERIALS, params={"grade": 12}).json()] == [item["id"]]
    assert client.get(MATERIALS, params={"grade": 11}).json() == []

    url = f"{MATERIALS}/{item['id']}"
    content = client.get(url + "/content")
    assert content.content == PDF and content.headers["content-disposition"].startswith("attachment")
    change = {"description": "Mới", "previous_description": "Bài giảng"}
    assert client.put(url, json=change).status_code == 204
    assert client.put(url, json=change).status_code == 204
    assert client.put(url, json={"description": "Khác", "previous_description": "Bài giảng"}).status_code == 409
    assert client.delete(url).status_code == 204
    assert client.delete(url).status_code == 204
    assert client.get(url + "/content").status_code == 404
    assert stored(settings.material_storage_root) == []


def test_material_rejects_bad_files_and_students(api, monkeypatch):
    client, _ = api
    assert upload(client, name="trang.html", content=b"<html>").status_code == 415
    assert upload(client, name="gia.pdf", content=b"<html>").status_code == 415
    assert upload(client, grade="9").status_code == 422
    assert upload(client, description="x" * 251).status_code == 422
    monkeypatch.setattr("app.modules.materials.teacher.service.MAX_UPLOAD_BYTES", 5)
    assert upload(client).status_code == 413
    assert stored(settings.material_storage_root) == []
    assert upload(client, headers=auth(2)).status_code == 403
    assert client.get(MATERIALS, params={"grade": 12}, headers=auth(2)).status_code == 403
    assert client.get(MATERIALS + "/1/content", headers=auth(2)).status_code == 403


def test_student_class_members_are_scoped_to_current_class(api, monkeypatch):
    from app.modules.classes.student.router import _read_members
    client, factory = api
    monkeypatch.setattr("app.modules.classes.student.router.center_local_now", lambda: NOW)
    monkeypatch.setattr("app.modules.classes.student.router.settings.center_teacher_name", "Lưu Hạnh")
    url = "/student/class/members"
    with factory.begin() as db:
        db.add(Class(id=2, name="10B", grade=10, starts_at=NOW - timedelta(days=20)))
        db.flush()
        db.add_all([
            ClassEnrollment(student_id=2, class_id=1, starts_at=NOW - timedelta(days=10)),
            ClassEnrollment(student_id=2, class_id=2, starts_at=NOW - timedelta(days=20), ends_at=NOW - timedelta(days=10)),
            ClassEnrollment(student_id=5, class_id=2, starts_at=NOW + timedelta(days=1)),
        ])
    assert client.get(url).status_code == 403
    grouped = _read_members(factory, {2, 3, 5})
    assert set(grouped) == {2, 5}
    assert grouped[2].my_index == 0 and grouped[5].my_index == 1
    assert grouped[2].names == grouped[5].names == ["HS 2", "HS 5"]
    assert client.get(url, headers=auth(2), params={"class_id": 2}).json() == {
        "class_name": "10A", "teacher_name": "Lưu Hạnh", "names": ["HS 2", "HS 5"], "my_index": 0,
    }
    with factory.begin() as db:
        db.get(User, 5).full_name = "HS 2"
    assert client.get(url, headers=auth(5)).json() == {
        "class_name": "10A", "teacher_name": "Lưu Hạnh", "names": ["HS 2", "HS 2"], "my_index": 1,
    }
    assert client.get(url, headers=auth(4)).json() is None
    assert client.get(url, headers=auth(6)).json() is None
    with factory.begin() as db:
        db.get(Class, 1).ends_at = NOW
    assert client.get(url, headers=auth(2)).json() is None


def test_student_materials_are_available_after_upload_and_only_in_current_grade(api):
    client, factory = api
    student_url = "/student/materials"
    assert client.get(student_url).status_code == 403
    assert client.get(student_url, headers=auth(2)).json() == {"grade": 10, "materials": []}
    visible = upload(client, grade="10", description="Tài liệu khối 10").json()
    other = upload(client, grade="11", description="Tài liệu khối 11").json()
    assert client.get(student_url, headers=auth(2), params={"grade": 11}).json() == {"grade": 10, "materials": [visible]}
    # Em cùng khối xem được kho dù chưa xếp lớp; hồ sơ nghỉ học không còn quyền.
    assert client.get(student_url, headers=auth(3)).json() == {"grade": 11, "materials": [other]}
    assert client.get(student_url, headers=auth(6)).json() == {"grade": None, "materials": []}
    response = client.get(f"{student_url}/{visible['id']}/content", headers=auth(2))
    assert response.content == PDF and response.headers["content-disposition"].startswith("attachment")
    assert client.get(f"{student_url}/{other['id']}/content", headers=auth(2)).status_code == 404
    assert client.get(f"{student_url}/{other['id']}/content", headers=auth(6)).status_code == 404
    with factory.begin() as db:
        db.get(Student, 2).grade = 11
    # Quyền tải được tính lại từ hồ sơ, kể cả khi học sinh vẫn dùng phiên cũ.
    assert client.get(f"{student_url}/{visible['id']}/content", headers=auth(2)).status_code == 404
    assert client.get(student_url, headers=auth(2)).json() == {"grade": 11, "materials": [other]}
