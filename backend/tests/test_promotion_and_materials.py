from datetime import datetime, timedelta
from urllib.parse import quote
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
from app.models.admin import AuditEntry
from app.models.classroom import Class, ClassEnrollment
from app.models.exam import Exam, ExamParticipant
from app.models.exam_attempt import ExamAttempt
from app.models.exam_paper import ExamAnswerKey, ExamPaper
from app.models.material import GradeMaterial
from app.models.schedule import ClassSession, SessionAbsence, SessionAttendance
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


def test_individually_added_student_ranks_with_class_at_opening_and_rounds_half_up(api):
    client, factory = api
    start = NOW - timedelta(days=2)
    with factory.begin() as db:
        db.add(Class(id=2, name="10B", grade=10, default_capacity=5, starts_at=NOW - timedelta(days=90)))
        db.add(ExamPaper(id=1, created_by=1, title="Test", kind="structured", structure={},
                         structure_hash="abc", created_at=start))
        db.flush()
        # Em 2 học 10A lúc mở đề, sau đó chuyển sang 10B.
        db.add(ClassEnrollment(student_id=2, class_id=1, starts_at=NOW - timedelta(days=80), ends_at=NOW - timedelta(days=1)))
        db.add(ClassEnrollment(student_id=2, class_id=2, starts_at=NOW - timedelta(days=1)))
        for exam_id, scores in [(1, {2: 1.25, 5: 8}), (2, {2: 10, 5: 8})]:
            db.add(Exam(id=exam_id, title=f"Kỳ {exam_id}", kind="exam", created_by=1, status="published",
                        paper_id=1, created_at=start, opens_at=start, closes_at=start + timedelta(hours=1),
                        duration_minutes=30, results_visible_at=NOW))
            db.flush()
            for uid, score in scores.items():
                direct = uid == 2
                db.add(ExamParticipant(exam_id=exam_id, student_id=uid, class_id=None if direct else 1,
                                       added_via="student" if direct else "class"))
                db.add(ExamAttempt(exam_id=exam_id, student_id=uid, started_at=start, deadline_at=start + timedelta(minutes=30),
                                   submitted_at=start + timedelta(minutes=10), status="submitted",
                                   score=score, max_score=10, answers={}))
    for uid in (2, 5):
        data = client.get("/student/exams/leaderboard", headers=auth(uid)).json()
        assert data["classes"] == [{"id": 1, "name": "10A"}]
        assert [row["score"] for row in data["rows"]] == [8.0, 5.63]
        assert [row["is_self"] for row in data["rows"]] == [uid == 5, uid == 2]


@pytest.mark.parametrize("scheduled", [False, True])
def test_release_results_updates_all_three_student_views(api, monkeypatch, scheduled):
    from scripts import sweep_attempts

    from app.database.database import DbSession
    from app.modules.exams.attempts.repository import AttemptRepository
    from app.modules.exams.attempts.service import AttemptService
    from app.modules.exams.teacher.monitor.router import get_control_service
    from app.modules.exams.teacher.control.service import TeacherControlService

    now = NOW.replace(microsecond=900_000)

    def control(db: DbSession):
        return TeacherControlService(AttemptService(AttemptRepository(db)),
                                     now_fn=lambda: now)

    monkeypatch.setitem(app.dependency_overrides, get_control_service, control)
    client, factory = api
    start = datetime(2025, 1, 1)
    with factory.begin() as db:
        db.add(ExamPaper(id=1, created_by=1, title="Test", kind="structured",
                         structure={"sections": [{"questions": [{"id": "1.1"}]}]},
                         structure_hash="abc", created_at=start, visibility="bank", status="locked"))
        db.add(ExamAnswerKey(paper_id=1, key={"1.1": {"type": "multiple_choice", "correct": "A"}}, scoring={}))
        db.add(Exam(id=1, title="Kiểm tra", kind="exam", created_by=1, status="published", paper_id=1,
                    created_at=start, opens_at=start, closes_at=start + timedelta(hours=1),
                    duration_minutes=30, show_correct_answers=False))
        from app.modules.exams.teacher.papers.repository import PaperRepository
        db.flush()
        PaperRepository(db).freeze_key(1, db.get(ExamAnswerKey, 1))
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
    learner = auth(2)
    release = "/teacher/exams/1/release-results"
    ranking = "/student/exams/leaderboard"
    practice = "/student/practice/papers"
    assert client.get(ranking, headers=learner).json()["rows"] == []
    assert client.get(practice, headers=learner).json()["papers"] == []
    assert client.get(path, headers=learner).json() == []
    assert client.post(release, headers=learner).status_code == 403
    with factory.begin() as db:
        attempt = db.scalar(select(ExamAttempt))
        attempt.status = "in_progress"
    assert client.post(release).status_code == 409
    legacy = "/teacher/exams/1/results-visibility"
    assert client.put(legacy, json={"visible_at": NOW.isoformat()}).status_code == 409
    assert client.get(ranking, headers=learner).json()["rows"] == []
    visible_at = NOW
    if scheduled:
        due = NOW + timedelta(seconds=2)
        schedule = "/teacher/exams/1/results-publication-schedule"
        body = {"visible_at": "2027-06-10T02:00:02Z"}
        signals = []
        monkeypatch.setattr(sweep_attempts, "get_session_factory", lambda: factory)
        monkeypatch.setattr(sweep_attempts, "center_local_now", lambda: now)
        monkeypatch.setattr(sweep_attempts, "publish", signals.append)
        monkeypatch.setattr(clock, "center_local_now", lambda: now)
        assert client.put(schedule, json=body, headers=learner).status_code == 403
        assert client.put(schedule, json={"visible_at": NOW.isoformat()}).status_code == 409
        assert client.put(schedule, json=body).status_code == 200
        assert client.put(schedule, json={"visible_at": None}).status_code == 200
        with factory() as db:
            assert db.get(Exam, 1).results_scheduled_at is None
        assert client.put(schedule, json=body).status_code == 200
        with factory() as db:
            exam = db.get(Exam, 1)
            assert exam.results_visible_at is None and exam.results_scheduled_at == due
        assert sweep_attempts.publish_due_results_once() == 0
        now = due
        assert sweep_attempts.publish_due_results_once() == 0
        assert client.get(ranking, headers=learner).json()["rows"] == []
        assert client.get(practice, headers=learner).json()["papers"] == []
        assert client.get(path, headers=learner).json() == []
        assert signals == []
        visible_at = due
    with factory.begin() as db:
        db.scalar(select(ExamAttempt)).status = "submitted"
    if scheduled:
        assert sweep_attempts.publish_due_results_once() == 1
        assert sweep_attempts.publish_due_results_once() == 0
        assert signals == [("exams", "monitor", "reports")]
        assert client.put(schedule, json={"visible_at": None}).status_code == 409
    else:
        assert client.put(legacy, json={"visible_at": start.isoformat()}).status_code == 200
    with factory() as db:
        snapshot = db.get(Exam, 1)
        original = snapshot.results_visible_at, snapshot.version
        assert original[0] == visible_at
        assert snapshot.results_scheduled_at is None
    assert client.post(release).status_code == 200
    assert client.get(path, headers=learner).json() == []
    with factory.begin() as db:
        current = db.get(Exam, 1)
        assert (current.results_visible_at, current.version) == original
        db.get(Exam, 1).show_correct_answers = True
    assert client.get(ranking, headers=learner).json()["rows"][0]["is_self"] is True
    assert client.get(practice, headers=learner).json()["papers"][0]["id"] == 1
    rows = client.get(path, headers=learner).json()
    assert len(rows) == 1
    assert (rows[0]["name"], rows[0]["correct"], rows[0]["total"]) == ("Hàm số", 1, 1)
    assert client.get(path, headers=auth(3)).json() == []
    analytics = "/student/exams/statistics"
    assert client.get(analytics, headers=learner).json() == {
        "scores": client.get("/student/exams/scores", headers=learner).json(), "topics": rows,
    }
    assert client.get(analytics, headers=auth(3)).json() == {"scores": [], "topics": []}


@pytest.fixture
def api(sqlite_engine, monkeypatch, tmp_path):
    factory = sessionmaker(bind=sqlite_engine)
    with factory.begin() as db:
        db.add(User(id=99, full_name="Trợ giảng", role=UserRole.TEACHING_ASSISTANT,
                    phone_number="99", hashed_password="unused", must_change_password=False))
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
    from app.modules.dashboard.student.attendance.router import (
        get_student_attendance_service,
    )
    from app.modules.schedule.student.weekly.router import (
        _read_overview,
        _read_overviews,
    )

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


def test_bank_paper_preserves_true_false_statements(api):
    client, _ = api
    key = str(uuid4())
    path = f"/teacher/questions/{key}"
    body = {"grade": "12", "topic": "Hàm số", "level": "Thông hiểu",
            "content": "Xét hàm số $y=x^2$.", "options": {"a": "Có cực tiểu", "b": "Có cực đại",
            "c": "Có giá trị nhỏ nhất", "d": "Có giá trị lớn nhất"}, "answer": "10-0", "version": 0}
    assert client.put(path, json=body).status_code == 200
    payload = {"title": "Đề đúng sai", "client_key": str(uuid4()), "questions": [{"id": key, "version": 1}]}
    assert client.post("/teacher/questions/papers", json=payload).status_code == 409
    assert client.put(path, json={**body, "answer": "1010", "version": 1}).status_code == 200
    payload["questions"][0]["version"] = 2
    response = client.post("/teacher/questions/papers", json=payload)
    assert response.status_code == 201, response.text
    paper = client.get(f"/teacher/exams/papers/{response.json()['paper_id']}").json()
    question = paper["sections"][0]["questions"][0]
    assert question["type"] == "true_false"
    assert question["statements"] == list("abcd")
    assert paper["answers"]["1.1"] == {"a": True, "b": False, "c": True, "d": False}


def test_bank_paper_preserves_multiple_choice_options(api):
    client, _ = api
    key = str(uuid4())
    body = {"grade": "12", "topic": "Đạo hàm", "level": "Nhận biết",
            "content": "Đạo hàm của $x^2$ là gì?", "options": {"A": "$x$", "B": "$2x$", "C": "$2$", "D": "$x^2$"},
            "answer": "B", "version": 0}
    response = client.put(f"/teacher/questions/{key}", json=body)
    assert response.status_code == 200, response.text
    assert response.json()["options"] == body["options"]
    created = client.post("/teacher/questions/papers", json={
        "title": "Đề trắc nghiệm", "client_key": str(uuid4()),
        "questions": [{"id": key, "version": 1}],
    })
    assert created.status_code == 201, created.text
    paper = client.get(f"/teacher/exams/papers/{created.json()['paper_id']}").json()
    question = paper["sections"][0]["questions"][0]
    assert question["type"] == "multiple_choice"
    assert question["options"] == ["A", "B", "C", "D"]
    assert question["content"]["options"]["B"][0]["latex"] == "2x"
    assert paper["answers"] == {"1.1": "B"}


def test_bank_paper_lists_each_ineligible_answer(api):
    client, _ = api
    ids = [str(uuid4()) for _ in range(3)]
    for key, content, answer in zip(
        ids,
        [
            "Xét chiều biến thiên của f(x) = x² − 4x + 1.",
            "Tìm các khoảng đồng biến và nghịch biến của g(x) = x³ − 3x.",
            "Giải thích vì sao h(x) = x³ đồng biến trên ℝ dù h′(0) = 0.",
        ],
        ["2", "", "x" * 51],
    ):
        response = client.put(f"/teacher/questions/{key}", json={
            "grade": "12", "topic": "Tính đơn điệu", "level": "Nhận biết",
            "content": content, "answer": answer, "version": 0,
        })
        assert response.status_code == 200

    response = client.post("/teacher/questions/papers", json={
        "title": "Đề thử", "client_key": str(uuid4()),
        "questions": [{"id": key, "version": 1} for key in ids],
    })
    assert response.status_code == 409
    detail = response.json()["detail"]
    assert "Câu 2 · Tìm các khoảng đồng biến và nghịch biến của g(x) = x³ − 3x. · Chưa có đáp án." in detail
    assert "Câu 3 · Giải thích vì sao h(x) = x³ đồng biến trên ℝ dù h′(0) = 0. · Đáp án dài 51 ký tự." in detail
    assert "Câu 1 ·" not in detail


@pytest.mark.parametrize("placement", ["chapter", "lesson", "exercise", "none"])
def test_teacher_can_create_a_paper_from_owned_questions(api, placement):
    client, _ = api
    question_id = str(uuid4())
    question = dict(grade="12", topic="Đạo hàm", level="Nhận biết", content="Đạo hàm của 2x?", answer="2", version=0)
    assert client.put(f"/teacher/questions/{question_id}", json=question).status_code == 200
    chapter, lesson, exercise = ["f-" + str(uuid4()) for _ in range(3)]
    target = {"chapter": chapter, "lesson": lesson, "exercise": exercise}.get(placement)
    tree = dict(version=0, assignments={question_id: target} if target else {}, nodes=[
        dict(id=chapter, name="Hàm số", parent="12"),
        dict(id=lesson, name="Đạo hàm", parent=chapter),
        dict(id=exercise, name="Hàm bậc nhất", parent=lesson, kind="type"),
    ])
    assert client.put(MATERIALS + "/folders/questions", json=tree).status_code == 200
    url = "/teacher/questions/papers"
    request = {"title": "Đề từ kho", "client_key": str(uuid4()), "questions": [{"id": question_id, "version": 2}]}
    assert client.post(url, json=request).status_code == 409
    request["questions"][0]["version"] = 1
    assert client.post(url, json=dict(request, folder_version=0)).status_code == 409
    assert client.post(url, json=dict(request, questions=request["questions"] * 2)).status_code == 409
    request["folder_version"] = 1
    assert client.post(url, json=request, headers=auth(2)).status_code == 403
    response = client.post(url, json=request)
    assert response.status_code == 201, response.text
    assert client.post(url, json=request).json() == response.json()
    paper_id = response.json()["paper_id"]
    assert response.json()["missing"] == []
    assert client.get(f"/teacher/exams/papers/{paper_id}/topics").json()["topics"] == {"1.1": "Đạo hàm"}
    settings = client.get(f"/teacher/exams/papers/{paper_id}/topics").json()["practice"]
    assert settings == {"grade": None, "difficulties": {"1.1": "Nhận biết"}}
    labels = {"1.1": "Đạo hàm"}
    assert client.put(f"/teacher/exams/papers/{paper_id}/topics", json={
        "topics": labels, "previous_topics": labels, "previous_practice": settings,
        "practice": {**settings, "grade": 12},
    }).status_code == 204
    bank = "/student/practice/questions"
    assert client.get(bank, headers=auth(3)).json() == []
    [item] = client.get(bank, headers=auth(4)).json()
    assert (item["topic"], item["difficulty"]) == ("Đạo hàm", "Nhận biết")
    assert item["chapter"] == ("Hàm số" if target else "")
    assert item["lesson"] == ("Đạo hàm" if placement in ("exercise", "lesson") else "")
    assert item["exercise_type"] == ("Hàm bậc nhất" if placement == "exercise" else "")
    assert "answer" not in item["question"]
    check = {"action": "answer", "answer": "2", "client_key": str(uuid4())}
    for _ in range(2):
        result = client.post(f"{bank}/{paper_id}/1.1", headers=auth(4), json=check)
        assert result.json()["status"] == "correct"
    [item] = client.get(bank, headers=auth(4)).json()
    assert len(item["singles"]) == 1
    attempt = client.post(f"/student/practice/papers/{paper_id}/attempts?duration=30", headers=auth(4))
    assert attempt.status_code == 200, attempt.text
    submitted = client.post(f"/student/practice/attempts/{attempt.json()['attempt_id']}/submit",
                            headers=auth(4), json={"version": 0, "answers": {"1.1": "2"}})
    assert submitted.json()["result"]["correct_count"] == 1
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
        2: "promoted", 3: "promoted", 5: "in_class",
    }
    assert client.post(PROMOTION, json=selection(2, version=1)).status_code == 409
    with factory() as db:
        assert [db.get(Student, uid).grade for uid in (2, 3)] == [11, 12]
        assert db.get(Student, 2).promoted_at == NOW
    # Năm sau cô chuyển sớm hơn năm trước vẫn được: không có mốc tháng cố định.
    monkeypatch.setattr(clock, "center_local_now", lambda: datetime(2028, 4, 20))
    assert client.post(PROMOTION, json=selection(2, version=1)).json() == {"promoted": 1}


def test_undo_mistaken_promotion_restores_grade_and_previous_year(api, monkeypatch):
    client, factory = api
    earlier = NOW - timedelta(days=300)
    with factory.begin() as db:
        db.get(Student, 3).promoted_at = earlier
    assert client.post(PROMOTION, json=selection(2, 3)).json() == {"promoted": 2}
    preview = {s["student_id"]: s for s in client.get(PROMOTION).json()["students"]}
    assert (preview[3]["grade"], preview[3]["status"], preview[3]["can_undo"]) == (12, "promoted", True)
    # Chỉ giáo viên hoàn tác; em chưa chuyển hoặc gửi trùng thì không đổi em nào.
    assert client.post(PROMOTION + "/undo", headers=auth(99), json=selection(2, version=1)).status_code == 403
    for invalid in (selection(2, 5, version=1), selection(2, 2, version=1), selection(2, version=0)):
        assert client.post(PROMOTION + "/undo", json=invalid).status_code == 409
    # Em đã làm bài ở khối mới thì giữ khối, cô sửa khối trong hồ sơ nếu cần.
    with factory.begin() as db:
        db.add(Exam(id=1, title="Đề 12", created_by=1, status="draft", created_at=NOW, opens_at=NOW,
                    closes_at=NOW + timedelta(days=1), duration_minutes=60))
        db.flush()
        db.add(ExamAttempt(exam_id=1, student_id=3, attempt_no=1, started_at=NOW + timedelta(minutes=1),
                           deadline_at=NOW + timedelta(hours=1), answers={}, status="in_progress"))
    monkeypatch.setattr(clock, "center_local_now", lambda: NOW + timedelta(hours=2))
    assert not {s["student_id"]: s for s in client.get(PROMOTION).json()["students"]}[3]["can_undo"]
    blocked = client.post(PROMOTION + "/undo", json=selection(2, 3, version=1))
    assert blocked.status_code == 409 and "1 học sinh" in blocked.json()["detail"]
    assert client.post(PROMOTION + "/undo", json=selection(2, version=1)).json() == {"promoted": 1}
    assert client.post(PROMOTION + "/undo", json=selection(2, version=2)).status_code == 409
    with factory() as db:
        assert (db.get(Student, 2).grade, db.get(Student, 2).promoted_at) == (10, None)
        assert (db.get(Student, 3).grade, db.get(Student, 3).promoted_at, db.get(Student, 3).previous_promoted_at) == (12, NOW, earlier)
        history = [(e.action, e.target, e.changes["Khối"]) for e in db.scalars(select(AuditEntry).where(AuditEntry.area == "Chuyển khối").order_by(AuditEntry.id))]
    assert history == [("Chuyển khối", "Học sinh #2", [10, 11]), ("Chuyển khối", "Học sinh #3", [11, 12]),
                       ("Hoàn tác chuyển khối", "Học sinh #2", [11, 10])]
    # Hoàn tác xong cô chuyển lại đúng đợt được ngay.
    assert client.post(PROMOTION, json=selection(2, version=2)).json() == {"promoted": 1}
    # Em bị khóa tài khoản không hiện trong danh sách chuyển khối.
    with factory.begin() as db:
        db.get(User, 2).is_active = False
    assert 2 not in {s["student_id"] for s in client.get(PROMOTION).json()["students"]}


def close_class(client, class_id, outcome="unplaced"):
    url = f"/teacher/classes/{class_id}/end"
    plan = client.get(url + "-preview")
    assert plan.status_code == 200, plan.text
    data = plan.json()
    return client.put(url, json=dict(reason="finished" if outcome == "finished" else "merge",
                      revision=data["revision"], decisions=[dict(id=s["id"], outcome=outcome) for s in data["students"]]))


def test_promoted_student_starts_at_lesson_one_and_keeps_old_lessons(api, monkeypatch):
    client, factory = api
    old_days = [datetime(2027, 5, day, 18) for day in (10, 17, 24)]
    with factory.begin() as db:
        for week, day in enumerate(old_days, 1):
            db.add(ClassSession(id=week, class_id=1, teaching_week=week, topic=f"Bài {week} khối 10", starts_at=day,
                                ends_at=day + timedelta(hours=3), attendance_closed_at=day + timedelta(hours=4)))
            db.flush()
            db.add(SessionAttendance(session_id=week, student_id=5))
    assert close_class(client, 1).status_code == 200
    assert client.post(PROMOTION, json=selection(5, version=1)).json() == {"promoted": 1}
    created = client.post("/teacher/classes", json={
        "assistant_id": 99, "title": "11A", "grade": 11, "capacity": 5, "first_date": "2027-06-14", "last_date": "2027-07-05",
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
    assert close_class(client, 1).status_code == 200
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

    assert close_class(client, 1).status_code == 200
    assert client.post(PROMOTION, json=selection(5, version=1)).json() == {"promoted": 1}

    def week():
        response = client.get("/schedule/weekly", params={"week_start": monday.date().isoformat()}, headers=auth(5))
        assert response.status_code == 200
        return response.json()

    # The old lesson stays visible even before a new class is assigned.
    assert [lesson["id"] for lesson in week()["sessions"]] == [1]

    created = client.post("/teacher/classes", json={
        "assistant_id": 99, "title": "11A", "grade": 11, "capacity": 5, "first_date": NOW.date().isoformat(),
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
    assert close_class(client, class_id).status_code == 200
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
        assert close_class(client, class_id, "finished" if class_id == 2 else "unplaced").status_code == 200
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


EDITABLE = ("name", "grade", "kind", "teaching_week", "topic", "is_reference", "description")


def edit(item, **changes):
    """Body for PUT /teacher/materials/{id}: the values the editor opened with, plus the changes."""
    previous = {key: item[key] for key in EDITABLE}
    return {**previous, **changes, "previous": previous}


def upload(client, content=PDF, name="Đạo hàm.pdf", headers=None, **fields):
    data = {"upload_id": str(uuid4()), "grade": "12", "kind": "lesson", **fields}
    return client.post(MATERIALS, data=data, files={"file": (name, content)}, headers=headers)


def stored(root):
    return [path for path in root.rglob("*") if path.is_file()]


def test_teacher_bell_is_not_created_by_refresh_signals(api):
    from app.core.changes import publish

    client, _ = api
    publish(("schedule", "reports", "monitor", "integrity", "directory", "questions-1", "materials"))
    assert not client.get("/notifications", headers=auth(1)).json()["items"]


def test_submission_batch_shares_teacher_refresh_only(api, monkeypatch):
    from app.core import changes

    client, factory = api
    published = []
    monkeypatch.setattr(changes, "publish", published.append)
    changes._submission_updates(factory, {2, 4})
    assert published == [("monitor", "reports", "scores-2", "scores-4")]
    for uid in (2, 4):
        items = client.get("/notifications", headers=auth(uid)).json()["items"]
        assert not items
    teacher = client.get("/notifications", headers=auth(1)).json()["items"]
    assert not teacher


def test_enrollment_batch_keeps_private_updates_scoped(api, monkeypatch):
    from app.core import changes

    client, factory = api
    published = []
    monkeypatch.setattr(changes, "publish", published.append)
    changes._enrollment_updates(factory, {4, 2})
    assert published == [("directory", "classes", "reports", "personal-2", "personal-4")]
    for uid in (2, 4):
        items = client.get("/notifications", headers=auth(uid)).json()["items"]
        assert not items
    assert client.post("/teacher/students/4/enrollment", headers=auth(2), json={
        "action": "withdraw", "version": 0, "enrollment_id": None,
    }).status_code == 403
    assert published[1:] == [("admin_journal",)]  # Only the audit log observes the rejected write.


def test_bell_history_is_private_persistent_and_read_only_for_selected_ids(api):

    client, factory = api

    def history(uid):
        response = client.get("/notifications", headers=auth(uid))
        assert response.headers["cache-control"] == "no-store"
        return response.json()

    assert upload(client, headers=auth(4)).status_code == 403
    assert not history(4)["items"]
    assert upload(client).is_success
    assert not history(1)["items"]
    student = history(4)["items"][0]
    assert student["topic"] == "materials"
    from app.modules.notifications.repository import NotificationRepository
    with factory.begin() as db:
        NotificationRepository(db).teacher_messages([(1, "schedule", "Đổi ca", "Test", "/teacher-schedule", None)], NOW)
    teacher = history(1)["items"][0]
    assert [n["topic"] for n in history(1)["items"]] == ["schedule"]
    assert {n["topic"] for n in history(4)["items"]} == {"materials"}
    assert not history(2)["items"]
    assert upload(client, name="B.pdf").is_success
    for _ in range(2):
        assert client.put("/notifications/read", headers=auth(4),
                          json={"ids": [teacher["id"], student["id"]]}).status_code == 204
    assert not history(1)["items"][-1]["is_read"]
    assert history(4)["items"][-1]["is_read"]
    assert history(4)["unread"]
    ids = [row["id"] for row in history(4)["items"]]
    assert client.put("/notifications/read", headers=auth(4), json={"ids": ids}).status_code == 204
    assert not history(4)["unread"]
    assert len(history(4)["items"]) == 2
    assert client.put("/notifications/read", json={"ids": []}).status_code == 422
    assert client.get("/notifications", headers={"Authorization": "Bearer invalid"}).status_code == 401


def test_read_receipt_only_signals_real_changes_and_never_clears_new_arrivals(api, monkeypatch):
    from app.modules.notifications import router

    client, factory = api
    sent = []
    monkeypatch.setattr(router, "publish", sent.append)
    assert upload(client).is_success
    seen = client.get("/notifications", headers=auth(4)).json()["items"][0]["id"]
    assert upload(client, name="B.pdf").is_success
    for uid in [2, 4, 4]:
        assert client.put("/notifications/read", headers=auth(uid), json={"ids": [seen]}).status_code == 204
    assert sent == [("notices-4",)]
    page = client.get("/notifications", headers=auth(4)).json()
    assert page["unread"] and [n["is_read"] for n in page["items"]] == [False, True]
    older = client.get("/notifications", headers=auth(4), params={"before": page["items"][0]["id"]}).json()
    assert older["unread"] and older["items"] == page["items"][1:]


def test_bell_history_cursor_stays_stable_across_new_arrivals(api):

    client, factory = api
    for _ in range(21):
        assert upload(client).is_success
    first = client.get("/notifications", headers=auth(4)).json()
    assert first["more"] and len(first["items"]) == 20
    assert upload(client).is_success
    cursor = first["items"][-1]["id"]
    older = client.get("/notifications", headers=auth(4), params={"before": cursor}).json()
    assert not older["more"] and len(older["items"]) == 1
    assert older["items"][0]["id"] < cursor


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
    assert client.put(url, json=edit({**item, "description": "stale"}, description="new")).status_code == 409
    assert version() == added
    assert client.put(url, json=edit(item, description="new")).status_code == 204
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
    before = other["class_catalog"]
    changes.publish(changes.topics_for("/teacher/students/{student_id}/enrollment", student=2))
    assert snapshot(3)["class_catalog"] == before
    changes.publish(changes.topics_for("/teacher/classes/{class_id}"))
    renamed = snapshot(3)["class_catalog"]
    assert renamed != before and snapshot(1)["class_catalog"] == renamed
    assert "class_catalog" in changes.topics_for("/teacher/classes/promotion")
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
    change = edit(item, description="Mới")
    assert client.put(url, json=change).status_code == 204
    assert client.put(url, json=change).status_code == 204
    assert client.put(url, json=edit(item, description="Khác")).status_code == 409
    assert client.delete(url).status_code == 204
    assert client.delete(url).status_code == 204
    assert client.get(url + "/content").status_code == 404
    assert stored(settings.material_storage_root) == []


def test_material_edit_renames_and_reclassifies_without_notifying(api):
    client, _ = api
    item = upload(client, teaching_week="3", topic="Đạo hàm", is_reference="true", description="Bản đầu").json()
    url = f"{MATERIALS}/{item['id']}"
    notices = len(client.get("/notifications", headers=auth(4)).json()["items"])
    change = edit(item, name="Bài 1 – Cực trị.pdf", kind="exercise", teaching_week=4, topic="  ",
                  is_reference=False, description=" Đã sửa ")
    assert client.put(url, json=change).status_code == 204
    saved = client.get(MATERIALS, params={"grade": 12}).json()[0]
    assert {key: saved[key] for key in EDITABLE} == dict(
        name="Bài 1 – Cực trị.pdf", grade=12, kind="exercise", teaching_week=4, topic=None, is_reference=False,
        description="Đã sửa")
    # Gửi lại đúng yêu cầu đã lưu (mạng rớt sau khi lưu) không báo xung đột.
    assert client.put(url, json=change).status_code == 204
    # Tab mở trước lần sửa trên giữ giá trị cũ: phải tải lại, không ghi đè.
    assert client.put(url, json=edit(item, description="Tab cũ")).status_code == 409
    assert client.get(url + "/content").headers["content-disposition"].endswith(quote("Bài 1 – Cực trị.pdf"))
    assert len(client.get("/notifications", headers=auth(4)).json()["items"]) == notices


@pytest.mark.parametrize("name", ["Đạo hàm.docx", ".pdf", "  .pdf", "a/b.pdf", "a\\b.pdf", "c:d.pdf", "x\x07.pdf", "x\x7f.pdf",
                                  "fdp.exe\u202e.pdf", "Đạo hàm"])
def test_material_edit_keeps_extension_and_rejects_unsafe_names(api, name):
    client, _ = api
    item = upload(client).json()
    assert client.put(f"{MATERIALS}/{item['id']}", json=edit(item, name=name)).status_code == 422
    assert client.get(MATERIALS, params={"grade": 12}).json()[0]["name"] == "Đạo hàm.pdf"


def test_material_edit_rejects_fields_outside_the_contract(api):
    client, _ = api
    item = upload(client).json()
    url = f"{MATERIALS}/{item['id']}"
    for change in (edit(item, grade=9), edit(item, kind="video"), edit(item, teaching_week=0),
                   edit(item, topic="x" * 101), {**edit(item), "storage_path": "../x"},
                   {key: value for key, value in edit(item).items() if key != "previous"}):
        assert client.put(url, json=change).status_code == 422
    assert client.put(MATERIALS + "/999", json=edit(item, description="x")).status_code == 404
    assert client.put(url, headers=auth(4), json=edit(item, description="x")).status_code == 403
    # Đổi hoa thường của đuôi vẫn giữ đúng loại tệp.
    assert client.put(url, json=edit(item, name="Đạo hàm.PDF")).status_code == 204


def test_material_edit_accepts_rows_saved_before_trimming(api):
    client, factory = api
    item = upload(client).json()
    with factory.begin() as db:
        row = db.get(GradeMaterial, item["id"])
        row.topic, row.description = "", " Cũ "
    opened = client.get(MATERIALS, params={"grade": 12}).json()[0]
    assert client.put(f"{MATERIALS}/{item['id']}", json=edit(opened, kind="review")).status_code == 204
    assert client.get(MATERIALS, params={"grade": 12}).json()[0]["kind"] == "review"


def test_material_grade_change_leaves_the_old_grade_folder(api):
    client, _ = api
    item = upload(client, teaching_week="2", topic="Đạo hàm").json()
    key = str(item["id"])
    url = MATERIALS + "/folders/documents"
    node = dict(id="f-" + str(uuid4()), name="Chương 1", parent="12", kind="folder")
    version = client.get(url).json()["version"]
    assert client.put(url, json=dict(version=version, nodes=[node], assignments={key: node["id"]})).status_code == 200
    stale = dict(version=version + 1, nodes=[node], assignments={key: node["id"]})

    change = edit(item, grade=11, teaching_week=None, topic=None)
    assert client.put(f"{MATERIALS}/{key}", json=change).status_code == 204
    tree = client.get(url).json()
    # Giữ phiên bản: tạo đề từ Ngân hàng câu hỏi cũng so phiên bản này, không được báo xung đột giả.
    assert tree["assignments"] == {} and tree["version"] == version + 1
    # Cây mở trước khi đổi khối không gắn lại tài liệu vào thư mục của khối cũ.
    assert client.put(url, json=stale).status_code == 422
    assert client.get(url).json()["assignments"] == {}
    assert client.get(MATERIALS, params={"grade": 12}).json() == []
    assert [row["id"] for row in client.get(MATERIALS, params={"grade": 11}).json()] == [item["id"]]
    # Đổi về khối 12 không tự gắn lại thư mục cũ.
    moved = client.get(MATERIALS, params={"grade": 11}).json()[0]
    assert client.put(f"{MATERIALS}/{key}", json=edit(moved, grade=12)).status_code == 204
    assert client.get(url).json()["assignments"] == {}


def test_upload_name_drops_hidden_characters_and_grade_change_drops_old_lesson(api):
    # B07: tên tệp tải lên không giả đuôi bằng ký tự đảo chiều chữ, không nhận ký tự cấm.
    client, _ = api
    item = upload(client, name="bai\u202egnp.pdf").json()
    assert item["name"] == "baignp.pdf"
    assert upload(client, name="bai\u200b  giang.pdf").json()["name"] == "bai giang.pdf"
    for bad in ("b*c?.pdf", "a:b.pdf", "\u202e.pdf"):
        assert upload(client, name=bad).status_code == 415, bad
    # B08: đổi khối qua API mà giữ buổi, chủ đề của khối cũ thì bị từ chối; bỏ đi thì được.
    lesson = upload(client, teaching_week="2", topic="Đạo hàm").json()
    url = f"{MATERIALS}/{lesson['id']}"
    for kept in (dict(grade=11), dict(grade=11, topic=None), dict(grade=11, teaching_week=None)):
        assert client.put(url, json=edit(lesson, **kept)).status_code == 422, kept
    assert client.put(url, json=edit(lesson, grade=11, teaching_week=None, topic=None)).status_code == 204


DOCX = b"PK\x03\x04 ban sua"


def replace(client, item, content=DOCX, name="Bản sửa.docx", upload_id=None, headers=None, previous=None):
    data = {"upload_id": upload_id or str(uuid4()), "previous_updated_at": previous or item["updated_at"]}
    return client.put(f"{MATERIALS}/{item['id']}/content", data=data, files={"file": (name, content)}, headers=headers)


def test_material_replace_keeps_links_and_removes_the_old_file(api, monkeypatch):
    client, factory = api
    item = upload(client, teaching_week="3", topic="Đạo hàm", is_reference="true", description="Bản đầu").json()
    key = str(item["id"])
    tree_url = MATERIALS + "/folders/documents"
    node = dict(id="f-" + str(uuid4()), name="Chương 1", parent="12", kind="folder")
    version = client.get(tree_url).json()["version"]
    assert client.put(tree_url, json=dict(version=version, nodes=[node], assignments={key: node["id"]})).status_code == 200
    with factory.begin() as db:
        created = db.get(GradeMaterial, item["id"]).created_at
    notices = len(client.get("/notifications", headers=auth(4)).json()["items"])
    monkeypatch.setattr(clock, "center_local_now", lambda: NOW + timedelta(minutes=5))

    upload_id = str(uuid4())
    response = replace(client, item, upload_id=upload_id)
    assert response.status_code == 200
    saved = response.json()
    # Giữ phần chữ của tên, đuôi theo tệp mới; phân loại và mô tả giữ nguyên.
    assert (saved["id"], saved["name"], saved["size_bytes"]) == (item["id"], "Đạo hàm.docx", len(DOCX))
    assert {key: saved[key] for key in EDITABLE if key != "name"} == {key: item[key] for key in EDITABLE if key != "name"}
    assert saved["updated_at"] != item["updated_at"]
    content = client.get(f"{MATERIALS}/{key}/content")
    assert content.content == DOCX and content.headers["content-disposition"].endswith(quote("Đạo hàm.docx"))
    assert [path.read_bytes() for path in stored(settings.material_storage_root)] == [DOCX]
    assert client.get(tree_url).json()["assignments"] == {key: node["id"]}
    with factory.begin() as db:
        assert db.get(GradeMaterial, item["id"]).created_at == created
    assert client.get(f"/student/materials/{key}/content", headers=auth(4)).content == DOCX
    assert len(client.get("/notifications", headers=auth(4)).json()["items"]) == notices

    # Gửi lại đúng lượt thay (mạng rớt sau khi lưu) không thay thêm lần nữa.
    again = replace(client, item, content=PDF, name="khác.pdf", upload_id=upload_id)
    assert again.status_code == 200 and again.json() == saved
    assert [path.read_bytes() for path in stored(settings.material_storage_root)] == [DOCX]
    # Tab mở trước lần thay giữ thời điểm cũ: phải tải lại, không ghi đè tệp vừa thay.
    assert replace(client, item, content=PDF, name="x.pdf").status_code == 409
    assert [path.read_bytes() for path in stored(settings.material_storage_root)] == [DOCX]
    # Sau khi thay, sửa tên theo bản trả về vẫn qua kiểm tra xung đột của lát 2.1.
    assert client.put(f"{MATERIALS}/{key}", json=edit(saved, name="Đạo hàm mới.docx")).status_code == 204


def test_material_replace_rejects_bad_files_without_touching_the_old_one(api):
    client, _ = api
    item = upload(client).json()
    for name, content, status in [("x.exe", b"MZ", 415), ("x.pdf", b"not pdf", 415), ("x.docx", PDF, 415), ("", PDF, 422)]:
        assert replace(client, item, content=content, name=name).status_code in (status, 422), name
    assert replace(client, {**item, "id": 999}).status_code == 404
    assert replace(client, item, headers=auth(4)).status_code == 403
    assert client.put(f"{MATERIALS}/{item['id']}/content", data={"upload_id": str(uuid4())},
                      files={"file": ("x.pdf", PDF)}).status_code == 422
    assert client.get(MATERIALS, params={"grade": 12}).json()[0] == item
    assert [path.read_bytes() for path in stored(settings.material_storage_root)] == [PDF]
    # Trợ giảng thay được như khi tải lên.
    assert replace(client, item, headers=auth(99)).status_code == 200


def test_material_replace_keeps_a_name_without_extension_within_the_limit(api):
    client, factory = api
    item = upload(client, name="a" * 251 + ".pdf").json()
    assert replace(client, item, name="b.docx").status_code == 422
    assert client.get(f"{MATERIALS}/{item['id']}/content").content == PDF
    assert len(stored(settings.material_storage_root)) == 1


def test_assistant_manages_shared_materials_without_class_assignment(api):
    client, factory = api
    assistant = auth(99)
    with factory.begin() as db:
        db.add(Class(id=2, name="10B", grade=10, starts_at=NOW - timedelta(days=90)))
        db.flush()
        db.add(ClassEnrollment(student_id=2, class_id=2, starts_at=NOW - timedelta(days=80)))

    item = upload(client, grade=10, teaching_week=3, description="Bản đầu").json()
    url = f"{MATERIALS}/{item['id']}"
    assert client.get(MATERIALS, params={"grade": 10}, headers=assistant).json() == [item]
    assert client.get(url + "/content", headers=assistant).content == PDF
    change = edit(item, description="Đã sửa")
    assert client.put(url, headers=assistant, json=change).status_code == 204

    def materials(uid):
        return client.get("/student/materials", headers=auth(uid)).json()["materials"]

    for uid in (2, 5):
        assert [(row["id"], row["description"]) for row in materials(uid)] == [(item["id"], "Đã sửa")]
    # Mọi học sinh đang học thấy toàn bộ tài liệu, không phân biệt khối (người dùng chốt 23/12).
    assert [row["id"] for row in materials(3)] == [item["id"]]
    assert client.delete(url, headers=assistant).status_code == 204
    assert materials(2) == materials(5) == []
    other = upload(client, grade=11, teaching_week=3, headers=assistant)
    assert other.status_code == 201
    assert materials(3) == materials(2) == materials(5) == [other.json()]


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
        "class_name": "10A", "teacher_name": "Lưu Hạnh", "assistant_name": None, "names": ["HS 2", "HS 5"], "my_index": 0,
    }
    with factory.begin() as db:
        db.get(User, 5).full_name = "HS 2"
        db.add(User(id=90, full_name="Đỗ Minh Trang", phone_number="0999999990", hashed_password="x",
                    role="TEACHING_ASSISTANT", must_change_password=False, is_active=True))
        db.flush()
        db.get(Class, 1).assistant_id = 90
    assert client.get(url, headers=auth(5)).json() == {
        "class_name": "10A", "teacher_name": "Lưu Hạnh", "assistant_name": "Đỗ Minh Trang",
        "names": ["HS 2", "HS 2"], "my_index": 1,
    }
    with factory.begin() as db:
        db.get(User, 90).is_active = False
    assert client.get(url, headers=auth(5)).json()["assistant_name"] is None
    assert client.get(url, headers=auth(4)).json() is None
    assert client.get(url, headers=auth(6)).json() is None
    with factory.begin() as db:
        db.get(Class, 1).ends_at = NOW
    assert client.get(url, headers=auth(2)).json() is None


def test_student_materials_are_available_after_upload_in_every_grade(api):
    client, factory = api
    student_url = "/student/materials"
    assert client.get(student_url).status_code == 403
    assert client.get(student_url, headers=auth(2)).json() == {"grade": 10, "materials": []}
    visible = upload(client, grade="10", description="Tài liệu khối 10").json()
    other = upload(client, grade="11", description="Tài liệu khối 11").json()
    # Mọi học sinh đang học thấy toàn bộ tài liệu, không phân biệt khối; grade để giao diện mở sẵn khối của em.
    assert client.get(student_url, headers=auth(2), params={"grade": 11}).json() == {"grade": 10, "materials": [visible, other]}
    assert client.get(student_url, headers=auth(3)).json() == {"grade": 11, "materials": [visible, other]}
    # Hồ sơ nghỉ học không còn quyền.
    assert client.get(student_url, headers=auth(6)).json() == {"grade": None, "materials": []}
    response = client.get(f"{student_url}/{visible['id']}/content", headers=auth(2))
    assert response.content == PDF and response.headers["content-disposition"].startswith("attachment")
    assert client.get(f"{student_url}/{other['id']}/content", headers=auth(2)).status_code == 200
    assert client.get(f"{student_url}/{other['id']}/content", headers=auth(6)).status_code == 404
    with factory.begin() as db:
        db.get(Student, 2).withdrawn_at = NOW
    # Quyền tải được tính lại từ hồ sơ, kể cả khi học sinh vẫn dùng phiên cũ.
    assert client.get(f"{student_url}/{visible['id']}/content", headers=auth(2)).status_code == 404


def test_student_can_reopen_materials_from_their_past_class_period(api):
    from app.models.material import GradeMaterial

    client, factory = api
    archive = upload(client, grade="11", name="Trong thời gian đã học.pdf").json()
    later = upload(client, grade="11", name="Tài liệu khóa sau.pdf").json()
    earlier = upload(client, grade="11", name="Tài liệu khóa trước.pdf").json()
    with factory.begin() as db:
        db.get(Student, 2).grade = 12
        db.add(Class(id=99, name="Lớp cũ", grade=11, starts_at=NOW - timedelta(days=365),
                     ends_at=NOW - timedelta(days=30)))
        db.flush()
        db.add(ClassEnrollment(student_id=2, class_id=99, starts_at=NOW - timedelta(days=300),
                               ends_at=NOW - timedelta(days=30)))
        db.get(GradeMaterial, archive["id"]).created_at = NOW - timedelta(days=200)
        db.get(GradeMaterial, later["id"]).created_at = NOW - timedelta(days=10)
        db.get(GradeMaterial, earlier["id"]).created_at = NOW - timedelta(days=350)

    url = "/student/materials"
    parent, child, hidden = ["f-" + str(uuid4()) for _ in range(3)]
    tree = dict(version=0, nodes=[
        dict(id=parent, name="Khối cũ", parent="11"),
        dict(id=child, name="Đã học", parent=parent),
        dict(id=hidden, name="Khóa sau", parent=parent),
    ], assignments={str(archive["id"]): child, str(later["id"]): hidden})
    assert client.put(MATERIALS + "/folders/documents", json=tree).status_code == 200
    library = client.get(url, headers=auth(2)).json()
    # Kho học sinh nay mở toàn bộ tài liệu và thư mục của mọi khối, không còn giới hạn theo khóa đã học.
    assert [node["id"] for node in library["folders"]] == [parent, child, hidden]
    assert library["assignments"] == {str(archive["id"]): child, str(later["id"]): hidden}
    rows = library["materials"]
    assert {row["id"] for row in rows if row["grade"] == 11} == {archive["id"], later["id"], earlier["id"]}
    for item in (archive, later, earlier):
        assert client.get(f"{url}/{item['id']}/content", headers=auth(2)).status_code == 200


def test_weekly_materials_group_by_grade_and_skip_withdrawn_students(api):
    client, factory = api
    for i in range(5):
        assert upload(client, teaching_week=8, name=f"De {i}.pdf").is_success
    page = client.get("/notifications", headers=auth(4)).json()
    assert len(page["items"]) == 1
    item = page["items"][0]
    assert item["href"] == "/student-materials?week=8" and item["topic"] == "materials"
    assert client.get("/notifications", headers=auth(2)).json()["items"] == []
    assert client.put("/notifications/read", headers=auth(4), json={"ids": [item["id"]]}).status_code == 204
    assert upload(client, teaching_week=8, name="Them.pdf").is_success
    assert client.get("/notifications", headers=auth(4)).json()["unread"]
    assert upload(client, grade=11, kind="exercise", teaching_week=8).is_success
    assert not client.get("/notifications", headers=auth(6)).json()["items"]


def test_reminder_windows_and_audiences(api):
    from app.modules.notifications.student import due_notices
    client, factory = api
    with factory.begin() as db:
        db.add(ClassSession(id=90, class_id=1, status="scheduled", topic="Test", teaching_week=1,
                            starts_at=NOW + timedelta(hours=1), ends_at=NOW + timedelta(hours=3)))
        db.add(ExamPaper(id=1, created_by=1, title="Test", kind="structured", structure={},
                         structure_hash="abc", created_at=NOW))
        db.flush()
        for eid, kind, opened, end in [(1, "exam", 30, 120), (2, "homework", -30, 1440), (3, "exam", -60, -1)]:
            db.add(Exam(id=eid, title=f"Đề {eid}", kind=kind, created_by=1, status="published",
                        paper_id=1, created_at=NOW, opens_at=NOW + timedelta(minutes=opened),
                        closes_at=NOW + timedelta(minutes=end), duration_minutes=30, show_correct_answers=eid == 3))
            db.flush()
            for uid in [2, 4]:
                db.add(ExamParticipant(exam_id=eid, student_id=uid, added_via="student"))
            if eid > 1:
                db.add(ExamAttempt(exam_id=eid, student_id=4, started_at=NOW-timedelta(minutes=20),
                                   deadline_at=NOW, submitted_at=NOW-timedelta(minutes=2), status="submitted",
                                   score=7, max_score=10, answers={}))

    for _ in range(2):
        with factory.begin() as db:
            due_notices(db, NOW)

    def messages(uid):
        return [row["title"] for row in client.get("/notifications", headers=auth(uid)).json()["items"]]

    assert messages(5) == ["Sắp đến giờ học"]
    assert sorted(messages(2)) == sorted([f"Sắp thi lúc {NOW + timedelta(minutes=30):%H:%M}", "Sắp hết hạn làm bài"])
    assert sorted(messages(4)) == sorted([f"Sắp thi lúc {NOW + timedelta(minutes=30):%H:%M}", "Đã có đáp án"])
    assert not messages(3)


def test_staff_notices_follow_actual_lesson_and_home_class(api):
    from app.models.assistant_shift import AssistantShift
    from app.models.notification import Notification
    from app.modules.notifications.teacher import due_teacher_notices

    client, factory = api
    with factory.begin() as db:
        db.add(User(id=98, full_name="Trợ giảng B", role=UserRole.TEACHING_ASSISTANT,
                    phone_number="98", hashed_password="unused", must_change_password=False))
        db.flush()
        db.get(Class, 1).assistant_id = 99
        for sid in (1, 2, 3):
            start = NOW + (timedelta(minutes=15) if sid == 3 else timedelta(days=sid-4))
            db.add(ClassSession(id=sid, class_id=1, teaching_week=sid, topic="Test",
                                starts_at=start, ends_at=start + timedelta(hours=1),
                                attendance_closed_at=start + timedelta(hours=1) if sid < 3 else None))
            db.flush()
            if sid < 3:
                db.add(SessionAbsence(session_id=sid, student_id=5, pending=False))
        db.add(AssistantShift(session_id=3, assistant_id=98, kind="cover"))
        db.flush()
        due_teacher_notices(db, NOW)
        db.flush()
        recipients = set(db.execute(select(Notification.user_id, Notification.topic)))
        assert recipients == {(1, "directory"), (1, "schedule"), (99, "directory"), (98, "schedule")}

    def topics(uid):
        return {row["topic"] for row in client.get("/notifications", headers=auth(uid)).json()["items"]}

    assert topics(99) == {"directory"}
    assert topics(98) == {"schedule"}
    with factory.begin() as db:
        db.get(Class, 1).assistant_id = 98
        db.get(AssistantShift, 3).assistant_id = 99
    assert not topics(99) and not topics(98)
    assert topics(1) == {"directory", "schedule"}
    with factory.begin() as db:
        db.delete(db.get(AssistantShift, 3))
    assert topics(98) == {"schedule"}
    assert not topics(99)


def test_teacher_notices_follow_each_alert_until_two_good_outcomes(api, monkeypatch):
    monkeypatch.setattr("app.modules.students.teacher.directory.service.center_local_now", lambda: NOW)
    from app.modules.notifications.teacher import due_teacher_notices
    client, factory = api

    def record(week, present):
        with factory.begin() as db:
            start = NOW - timedelta(days=10-week)
            db.add(ClassSession(id=week, class_id=1, teaching_week=week, topic="Test",
                                starts_at=start, ends_at=start+timedelta(hours=1),
                                attendance_closed_at=start+timedelta(hours=1)))
            db.flush()
            if present:
                db.add(SessionAttendance(session_id=week, student_id=5))
            else:
                db.add(SessionAbsence(session_id=week, student_id=5, pending=False))

    def history():
        for _ in range(2):
            with factory.begin() as db:
                due_teacher_notices(db, NOW)
        return client.get("/notifications").json()["items"]

    record(1, False)
    assert not history()
    record(2, False)
    messages = history()
    assert len(messages) == 1 and "vắng 2 buổi" in messages[0]["body"]
    assert messages[0]["href"] == "/teacher-students?q=HS5"
    alert = client.get("/teacher/dashboard/attention").json()["students"][0]
    assert client.put("/teacher/dashboard/attention/5/reminder", json={"version": alert["version"]}).status_code == 204
    record(3, True)
    assert history() == messages
    record(4, True)
    assert [r["title"] for r in history()] == ["Học sinh đã tiến bộ", "Học sinh cần chú ý"]
    record(5, False)
    record(6, False)
    assert len(history()) == 3
    record(7, True)
    record(8, True)
    assert len(history()) == 3  # The second warning was not sent to the student.


def test_teacher_notices_time_windows_grouping_and_exam_owner(api, monkeypatch):
    from scripts import sweep_attempts

    from app.models.exam_attempt import ExamLateSubmission
    from app.modules.notifications.teacher import due_teacher_notices

    client, factory = api
    with factory.begin() as db:
        db.add(User(id=7, full_name="GV 2", role=UserRole.TEACHER, phone_number="7",
                    hashed_password="unused", must_change_password=False))
        db.add(ClassSession(id=1, class_id=1, teaching_week=1, topic="Test",
                            starts_at=NOW+timedelta(minutes=30), ends_at=NOW+timedelta(hours=2)))
        db.add(ExamPaper(id=1, created_by=1, title="Test", kind="structured", structure={},
                         structure_hash="abc", created_at=NOW))
        db.flush()
        for eid, start, end in [(1, 30, 120), (2, -90, -1)]:
            db.add(Exam(id=eid, title=f"Thi {eid}", kind="exam", created_by=1, status="published",
                        paper_id=1, created_at=NOW, opens_at=NOW+timedelta(minutes=start),
                        closes_at=NOW+timedelta(minutes=end), duration_minutes=30,
                        results_scheduled_at=NOW if eid == 2 else None))
            db.flush()
            for uid in [2, 5]:
                db.add(ExamParticipant(exam_id=eid, student_id=uid, added_via="student"))
        for uid in [2, 5]:
            attempt = ExamAttempt(exam_id=2, student_id=uid, started_at=NOW-timedelta(minutes=60),
                                  deadline_at=NOW, submitted_at=NOW, status="submitted", score=8,
                                  max_score=10, answers={}, away_count=3 if uid == 2 else 1)
            db.add(attempt)
            db.flush()
            db.add(ExamLateSubmission(attempt_id=attempt.id, answers={}, received_at=NOW))

    def scan(now):
        with factory.begin() as db:
            due_teacher_notices(db, now)
        return client.get("/notifications").json()["items"]

    first = scan(NOW)
    assert len(first) == 5
    assert scan(NOW) == first
    assert [row["topic"] for row in client.get("/notifications", headers=auth(7)).json()["items"]] == ["schedule"]
    assert any("2/2" in row["body"] for row in first)
    assert any("2 bài chờ" in row["body"] for row in first)
    flagged = next(row for row in first if row["topic"] == "integrity")
    assert "1 học sinh" in flagged["body"]
    assert client.put("/notifications/read", json={"ids": [flagged["id"]]}).is_success
    assert next(r for r in scan(NOW) if r["id"] == flagged["id"])["is_read"]
    with factory.begin() as db:
        db.scalar(select(ExamAttempt).where(ExamAttempt.student_id == 5)).away_count = 4
    refreshed = scan(NOW)
    assert len(refreshed) == 5
    assert refreshed[0]["id"] > max(row["id"] for row in first)
    assert "2 học sinh" in refreshed[0]["body"] and not refreshed[0]["is_read"]
    assert client.put("/notifications/read", json={"ids": [flagged["id"]]}).is_success
    assert scan(NOW) == refreshed

    with factory.begin() as db:
        late = db.scalars(select(ExamLateSubmission).order_by(ExamLateSubmission.id)).all()
        attempt_id = late[0].attempt_id
        late[0].decision = "accepted"
    one = scan(NOW)[0]
    assert "1 bài chờ" in one["body"]
    assert client.put("/notifications/read", json={"ids": [one["id"]]}).is_success
    with factory.begin() as db:
        db.scalar(select(ExamLateSubmission).where(ExamLateSubmission.decision == "pending")).decision = "rejected"
        db.add(ExamLateSubmission(attempt_id=attempt_id, answers={}, received_at=NOW))
    # The waiting count is still one, but a different submission needs attention.
    new = scan(NOW)[0]
    assert new["id"] > one["id"] and not new["is_read"] and new["body"] == one["body"]
    with factory.begin() as db:
        db.scalar(select(ExamLateSubmission).where(ExamLateSubmission.decision == "pending")).decision = "accepted"
    assert not any("bài chờ" in r["body"] for r in scan(NOW))
    with factory.begin() as db:
        db.add(ExamLateSubmission(attempt_id=attempt_id, answers={}, received_at=NOW))
    reopened = scan(NOW)
    assert reopened[0]["id"] > new["id"] and not reopened[0]["is_read"]
    assert scan(NOW) == reopened
    monkeypatch.setattr(sweep_attempts, "get_session_factory", lambda: factory)
    monkeypatch.setattr(sweep_attempts, "center_local_now", lambda: NOW)
    assert sweep_attempts.publish_due_results_once() == 1
    assert sweep_attempts.publish_due_results_once() == 0
    assert [row["title"] for row in scan(NOW)].count("Đã công bố kết quả theo lịch") == 1


def test_deleting_a_material_withdraws_its_notice(api):
    client, factory = api
    recipient = auth(4)

    def titles():
        return [(row["title"], row["body"]) for row in client.get("/notifications", headers=recipient).json()["items"]]

    kept = upload(client, name="Giữ lại.pdf").json()
    gone = upload(client, name="Xóa đi.pdf").json()
    assert client.delete(f"{MATERIALS}/{gone['id']}").is_success
    assert [body for _, body in titles()] == ["Giữ lại"]
    # Thông báo gộp của một buổi chỉ mất khi tệp cuối cùng của đợt bị xóa.
    first = upload(client, name="Một.pdf", teaching_week=8).json()
    second = upload(client, name="Hai.pdf", teaching_week=8).json()
    assert client.delete(f"{MATERIALS}/{first['id']}").is_success
    assert len(titles()) == 2
    assert client.delete(f"{MATERIALS}/{second['id']}").is_success
    assert [body for _, body in titles()] == ["Giữ lại"]
    # Gắn buổi sau khi gửi rồi mới xóa: thông báo cũ không có khóa gộp vẫn được gỡ.
    from app.models.material import GradeMaterial
    with factory.begin() as db:
        db.get(GradeMaterial, kept["id"]).teaching_week = 9
    assert client.delete(f"{MATERIALS}/{kept['id']}").is_success
    assert titles() == []


def test_unread_filter_and_grouped_upload_beyond_first_page(api):
    client, _ = api
    recipient = auth(4)
    assert upload(client, teaching_week=8, name="Start.pdf").is_success
    old = client.get("/notifications", headers=recipient).json()["items"][0]
    for i in range(20):
        assert upload(client, name=f"Other{i}.pdf").is_success
    recent = client.get("/notifications", headers=recipient).json()["items"]
    assert len(recent) == 20 and old not in recent
    assert client.put("/notifications/read", headers=recipient,
                      json={"ids": [row["id"] for row in recent]}).is_success
    filtered = client.get("/notifications?unread_only=true", headers=recipient).json()
    assert filtered == {"items": [old], "unread": True, "more": False}
    assert upload(client, teaching_week=8, name="New.pdf").is_success
    assert client.put("/notifications/read", headers=recipient, json={"ids": [old["id"]]}).is_success
    newest = client.get("/notifications", headers=recipient).json()["items"][0]
    assert newest["id"] > recent[0]["id"] and not newest["is_read"]
    assert newest["href"] == old["href"]
    assert client.get("/notifications?unread_only=true", headers=recipient).json()["items"] == [newest]


def test_read_all_clears_older_pages_but_not_later_or_foreign_notices(api):
    client, _ = api
    recipient, classmate = auth(4), auth(5)
    for i in range(23):
        assert upload(client, name=f"Notice{i}.pdf").is_success
    page = client.get("/notifications", headers=recipient).json()
    others = client.get("/notifications", headers=classmate).json()["unread"]
    assert page["more"] and page["unread"] == 23
    assert upload(client, name="Later.pdf").is_success
    assert client.put("/notifications/read", headers=recipient, json={"up_to": page["items"][0]["id"]}).is_success
    after = client.get("/notifications", headers=recipient).json()
    assert after["unread"] == 1 and not after["items"][0]["is_read"]
    assert client.get("/notifications", headers=classmate).json()["unread"] == (others + 1 if others else 0)
    for body in ({}, {"ids": [1], "up_to": 1}, {"up_to": 0}):
        assert client.put("/notifications/read", headers=recipient, json=body).status_code == 422


def test_event_scan_runs_after_commit_and_never_wakes_itself(api, monkeypatch):
    from scripts import sweep_attempts

    from app.core import changes
    from app.modules.notifications.repository import NotificationRepository

    client, factory = api
    monkeypatch.setattr(sweep_attempts, "get_session_factory", lambda: factory)
    monkeypatch.setattr(sweep_attempts, "center_local_now", lambda: NOW)
    before = changes.notice_source_versions()
    with factory.begin() as db:
        db.add(ClassSession(class_id=1, teaching_week=1, topic="Test",
                            starts_at=NOW+timedelta(minutes=15), ends_at=NOW+timedelta(hours=2)))
    assert sweep_attempts.refresh_changed_notices(before) == before
    assert not client.get("/notifications").json()["items"]
    changes.publish(("schedule",))
    after = sweep_attempts.refresh_changed_notices(before)
    assert after != before
    assert client.get("/notifications").json()["items"][0]["title"] == "Sắp đến giờ dạy"
    assert changes.notice_source_versions() == after
    sent = []
    monkeypatch.setattr(changes, "publish", sent.append)
    with factory() as db:
        repo = NotificationRepository(db)
        repo.teacher_messages([(1, "monitor", "rollback", "test", "/teacher-exams", None)], NOW)
        db.rollback()
        db.commit()
        assert sent == []
        repo.teacher_messages([(1, "monitor", "commit", "test", "/teacher-exams", None)], NOW)
        assert sent == []
        db.commit()
    assert sent == [("notices-1",)]


def test_staff_share_document_tree_students_read_only_visible_grade(api):
    client, _ = api
    url = MATERIALS + "/folders/documents"
    key = str(upload(client).json()["id"])
    root, child, other = ["f-" + str(uuid4()) for _ in range(3)]
    draft = dict(version=0, nodes=[
        dict(id=root, name="Đạo hàm", parent="12"),
        dict(id=child, name="Cực trị", parent=root),
        dict(id=other, name="Khối khác", parent="11"),
    ], assignments={key: child})
    first = client.put(url, json=draft).json()
    assert first["version"] == 1
    assert client.get(url, headers=auth(99)).json() == first
    assert client.put(url, headers=auth(99), json=draft).status_code == 409
    first["nodes"][1]["name"] = "Đơn điệu"
    second = client.put(url, headers=auth(99), json=first).json()
    assert second["version"] == 2
    assert client.get(url).json() == second
    assert client.put(url, json=first).status_code == 409
    assert client.put(url, headers=auth(4), json=second).status_code == 403
    library = client.get("/student/materials", headers=auth(4)).json()
    assert library["folders"] == [draft["nodes"][0], dict(id=child, name="Đơn điệu", parent=root), draft["nodes"][2]]
    assert library["assignments"] == {key: child}
    # Học sinh khối khác thấy cùng cây; em đã nghỉ học không có kho.
    assert client.get("/student/materials", headers=auth(2)).json()["folders"] == library["folders"]
    data = client.get("/student/materials", headers=auth(6)).json()
    assert "folders" not in data and "assignments" not in data
    assert client.put(url, json=dict(version=2, nodes=[], assignments={})).status_code == 422
    assert client.put(url, json=dict(second, assignments={})).is_success
    assert client.put(url, json=dict(version=3, nodes=[], assignments={})).is_success
    remaining = client.get("/student/materials", headers=auth(4)).json()
    assert "assignments" not in remaining and "folders" not in remaining
    assert str(remaining["materials"][0]["id"]) == key


def test_teacher_folders(api):
    client, _ = api
    url = MATERIALS + "/folders/"
    docs = url + "documents"
    questions = url + "questions"
    assert client.get(docs, headers=auth(2)).status_code == 403
    parent = dict(id="f-" + str(uuid4()), name="Đạo hàm", parent="12", kind="folder")
    child = dict(id="f-" + str(uuid4()), name="Cực trị", parent=parent["id"], kind="folder")
    exercise = dict(id="f-" + str(uuid4()), name="Dạng 1", parent=parent["id"], kind="type")
    draft = dict(version=0, nodes=[parent, child, exercise], assignments={})
    assert client.put(questions, json=draft).status_code == 422
    exercise["parent"] = child["id"]
    assert client.put(docs, json=draft).status_code == 422
    assert client.put(questions, json=draft).status_code == 200
    assert client.put(questions, json=draft).status_code == 409
    assert client.get(docs).json()["nodes"] == [parent, child]
    draft["version"] = 1
    assert client.get(questions).json() == draft
    parent["parent"] = parent["id"]
    assert client.put(questions, json=draft).status_code == 422
    assert client.get(questions).json()["version"] == 1


def test_folder_assignment_and_removal(api):
    client, _ = api
    for scope in ["documents", "questions"]:
        url = MATERIALS + "/folders/" + scope
        if scope == "documents":
            key = str(upload(client).json()["id"])
        else:
            key = str(uuid4())
            data = dict(grade="12", topic="A", level="Nhận biết", content="1+1", answer="2", version=0)
            assert client.put("/teacher/questions/" + key, json=data).status_code == 200
        node = dict(id="f-" + str(uuid4()), name="A", parent="11", kind="folder")
        version = client.get(url).json()["version"]
        draft = dict(version=version, nodes=[node], assignments={key: node["id"]})
        assert client.put(url, json=draft).status_code == 422
        node["parent"] = "12"
        assert client.put(url, json=draft).status_code == 200
        assert client.get(url).json()["assignments"] == draft["assignments"]
        assert client.put(url, json=dict(version=version+1, nodes=[], assignments={})).status_code == 422
        assert client.put(url, json=dict(version=version+1, nodes=[node], assignments={})).is_success
        assert client.put(url, json=dict(version=version+2, nodes=[], assignments={})).is_success
        items = client.get(MATERIALS + "?grade=12" if scope == "documents" else "/teacher/questions")
        assert key in {str(item["id"]) for item in items.json()}


def test_shared_categories_staff_edit_students_read_only(api):
    client, factory = api
    url = "/teacher/exam-bank/categories"
    initial = client.get(url).json()
    assert client.put(url, headers=auth(4), json=dict(version=0, name="Ôn tập")).status_code == 403
    draft = dict(version=initial["version"], name="Ôn tập")
    first = client.put(url, headers=auth(99), json=draft).json()
    assert first["names"][-1] == "Ôn tập"
    assert client.put(url, json=draft).status_code == 409
    with factory.begin() as db:
        for uid in [1, 4]:
            db.add(ExamPaper(id=uid, created_by=uid, title="Toán", kind="structured", structure={},
                             structure_hash="abc", created_at=NOW, visibility="bank",
                             bank_labels=dict(grade=11, category="Ôn tập")))
    edit = dict(version=first["version"], previous="Ôn tập")
    assert client.put(url, json=edit).status_code == 409
    assert client.put(url, json=dict(edit, name="TỔNG ÔN")).status_code == 409
    renamed = client.put(url, json=dict(edit, name="Ôn tổng hợp")).json()
    assert client.get(url, headers=auth(99)).json() == renamed
    with factory() as db:
        for uid in [1, 4]:
            assert db.get(ExamPaper, uid).bank_labels == dict(grade=11, category="Ôn tổng hợp")
    assert "Ôn tổng hợp" in client.get("/student/practice/imports/word-prompt", headers=auth(4)).json()["prompt"]


def test_knowledge_migration_merges_only_matching_paths(monkeypatch):
    from pathlib import Path
    from runpy import run_path

    import sqlalchemy as sa
    from alembic import op

    migration = run_path(str(Path(__file__).parents[1] / "alembic/versions/b61ef2c3a458_shared_knowledge.py"))
    engine = sa.create_engine("sqlite://")
    with engine.begin() as db:
        monkeypatch.setattr(op, "get_bind", lambda: db)
        db.exec_driver_sql("CREATE TABLE document_folder_tree (id INTEGER PRIMARY KEY, version INTEGER, nodes JSON, assignments JSON)")
        db.exec_driver_sql("CREATE TABLE teacher_folder_trees (teacher_id INTEGER, scope TEXT, version INTEGER, nodes JSON, assignments JSON)")
        db.exec_driver_sql("CREATE TABLE exam_papers (id INTEGER PRIMARY KEY, created_by INTEGER, question_classification JSON)")
        meta = sa.MetaData()
        meta.reflect(db)
        docs, staff, papers = (meta.tables[name] for name in ("document_folder_tree", "teacher_folder_trees", "exam_papers"))
        def node(key, parent, name, kind="folder"):
            return dict(id=key, parent=parent, name=name, kind=kind)
        db.execute(docs.insert(), dict(id=1, version=1, nodes=[node("a", "12", "Hàm số"), node("b", "a", "Cực trị")],
                                       assignments={"1": "b"}))
        db.execute(staff.insert(), [
            dict(teacher_id=1, scope="questions", version=4, assignments={"q": "y"},
                 nodes=[node("y", "x", "CỰC TRỊ"), node("x", "12", "Hàm số"), node("z", "y", "Tìm", "type")]),
            dict(teacher_id=2, scope="questions", version=2, assignments={"r": "f"},
                 nodes=[node("d", "12", "Hàm số"), node("e", "d", "Cực trị"), node("f", "e", "Tìm", "type"),
                        node("g", "11", "Hàm số")]),
        ])
        db.execute(papers.insert(), dict(id=1, created_by=4, question_classification={
            "1": dict(teacher_id=2, knowledge_id="e", type_id="f")
        }))
        migration["upgrade"]()
        shared = db.execute(sa.select(docs)).one()
        assert shared.version == 5 and shared.assignments == {"1": "b"}
        assert [n["id"] for n in shared.nodes] == ["a", "b", "z", "g"]
        assert shared.nodes[2]["parent"] == "b"
        assert list(db.scalars(sa.select(staff.c.assignments).order_by(staff.c.teacher_id))) == [{"q": "b"}, {"r": "z"}]
        assert db.scalar(sa.select(papers.c.question_classification))["1"] == dict(teacher_id=2, knowledge_id="b", type_id="z")


def test_shared_knowledge_private_assignments_and_stale_edits(api):
    client, _ = api
    docs = MATERIALS + "/folders/documents"
    bank = MATERIALS + "/folders/questions"
    practice = "/student/practice/question-bank"
    file_id = str(upload(client).json()["id"])
    chapter, lesson, exercise = ["f-" + str(uuid4()) for _ in range(3)]
    nodes = [dict(id=chapter, name="Đạo hàm", parent="12", kind="folder"),
             dict(id=lesson, name="Cực trị", parent=chapter, kind="folder")]
    first = client.put(docs, json=dict(version=0, nodes=nodes, assignments={file_id: lesson})).json()
    teacher = client.get(bank).json()
    assert teacher == dict(version=1, nodes=nodes, assignments={})
    qid = str(uuid4())
    data = dict(grade="12", topic="A", level="Nhận biết", content="1+1", answer="2", version=0)
    assert client.put("/teacher/questions/" + qid, json=data).is_success
    teacher["nodes"].append(dict(id=exercise, name="Tìm cực trị", parent=lesson, kind="type"))
    teacher["assignments"] = {qid: exercise}
    assert client.put(bank, json=teacher).is_success
    assert client.put(docs, json=first, headers=auth(99)).status_code == 409
    assistant = client.get(bank, headers=auth(99)).json()
    assert assistant["assignments"] == {} and assistant["nodes"] == teacher["nodes"]
    assert client.put(bank, headers=auth(99), json=dict(assistant, nodes=nodes)).status_code == 422
    assert client.put(bank, headers=auth(99), json=assistant).is_success
    current = client.get(docs, headers=auth(99)).json()
    assert current["nodes"] == nodes and current["assignments"] == {file_id: lesson}
    assert client.put(docs, json=dict(current, nodes=nodes[:1], assignments={})).status_code == 422
    current["nodes"][1]["name"] = "Cực trị hàm số"
    assert client.put(docs, json=current, headers=auth(99)).is_success
    final = client.get(bank).json()
    assert final["assignments"] == {qid: exercise}
    assert final["nodes"][1]["name"] == "Cực trị hàm số"
    assert final["nodes"][2]["id"] == exercise
    assert client.get(practice, headers=auth(4)).json() == dict(nodes=final["nodes"], questions=[])
    assert client.get(bank, headers=auth(4)).status_code == 403
    student = client.get("/student/materials", headers=auth(4)).json()
    assert [n["id"] for n in student["folders"]] == [chapter, lesson]
    assert student["assignments"] == {file_id: lesson}


def test_word_to_bank_to_graded_practice(api, tmp_path, monkeypatch):
    from exam_documents import make_docx, opts, p, run

    client, _ = api
    monkeypatch.setattr(settings, "exam_source_storage_root", tmp_path / "source")
    chapter, lesson, exercise = ["f-" + str(uuid4()) for _ in range(3)]
    tree = dict(version=0, assignments={}, nodes=[
        dict(id=chapter, name="Số học", parent="12"),
        dict(id=lesson, name="Phép tính", parent=chapter),
        dict(id=exercise, name="Cộng", parent=lesson, kind="type"),
    ])
    assert client.put(MATERIALS + "/folders/questions", json=tree).status_code == 200
    source = "/teacher/exams/imports/source-files"
    file = make_docx(p(run(f"Câu 1. [[LMS:{lesson}|{exercise}|1]] Tính 1 + 1.")), opts(b="H"))
    source_id = client.post(source, files={"file": ("de.docx", file)}).json()["source_file_id"]
    q = client.get(f"{source}/{source_id}/docx-review").json()["sections"][0]["questions"][0]
    tags = q["import_tags"]
    assert tags == dict(knowledge=lesson, type=exercise, level="1")
    payload = dict(title="Tính tổng", source_file_id=source_id, client_key=str(uuid4()),
                   question_levels={"1.1": "Nhận biết"},
                   question_classification={"1.1": dict(knowledge_id=tags["knowledge"], type_id=tags["type"])},
                   sections=[dict(questions=[dict(number=q["number"], type=q["kind"], answer=q["answer"]["value"],
                                                  content=dict(stem=q["stem"], options=q["options"]))])])
    created = client.post("/teacher/exams/papers/bank", json=payload)
    assert created.status_code == 201, created.text
    pid = created.json()["paper_id"]
    assert not client.get("/student/practice/questions", headers=auth(4)).json()
    path = f"/teacher/exams/papers/{pid}/topics"
    previous = client.get(path).json()["practice"]
    result = client.put(path, json=dict(previous_topics={}, topics={}, previous_practice=previous,
                                        practice=dict(previous, grade=12)))
    assert result.status_code == 204, result.text
    assert not client.get("/student/practice/questions", headers=auth(3)).json()
    [item] = client.get("/student/practice/questions", headers=auth(4)).json()
    assert item["exercise_type"] == "Cộng" and "answer" not in item["question"]
    assert item["shared_classification"]
    tag = {"action": "tag", "client_key": str(uuid4()), "chapter": "Khác"}
    assert client.post(f"/student/practice/questions/{pid}/1.1", headers=auth(4), json=tag).status_code == 422
    docs = MATERIALS + "/folders/documents"
    updated = client.get(docs).json()
    updated["nodes"][1]["name"] = "Phép toán"
    assert client.put(docs, json=updated).is_success
    [item] = client.get("/student/practice/question-bank", headers=auth(4)).json()["questions"]
    assert (item["chapter"], item["lesson"], item["exercise_type"]) == ("Số học", "Phép toán", "Cộng")
    assert client.put(MATERIALS + "/folders/questions", json=dict(version=2, nodes=[], assignments={})).status_code == 422
    attempt = client.post(f"/student/practice/papers/{pid}/attempts?duration=20", headers=auth(4)).json()
    submitted = client.post(f"/student/practice/attempts/{attempt['attempt_id']}/submit", headers=auth(4),
                            json={"version": 0, "answers": {"1.1": "B"}})
    assert submitted.json()["result"]["correct_count"] == 1


def test_password_change_wakes_admin_sessions_and_teacher_account_views():
    from app.core import changes

    assert changes.topics_for("/change-password") == ("admin_sessions", "account")
    assert changes.topics_for("/login") == ("admin_sessions",)
