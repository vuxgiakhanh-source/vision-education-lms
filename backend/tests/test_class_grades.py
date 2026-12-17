from datetime import timedelta
from io import BytesIO

from openpyxl import load_workbook
from app.models.schedule import ClassSession, SessionAttendanceNote, SessionAttendance

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import sessionmaker

from app.core.clock import center_local_now
from app.core.enums.user_role import UserRole
from app.core.security import create_access_token
from app.database.database import get_session_factory
from app.main import app
from app.models.classroom import Class, ClassEnrollment
from app.models.exam import Exam, ExamParticipant
from app.models.exam_attempt import ExamAttempt
from app.models.exam_paper import ExamPaper
from app.models.student import Student
from app.models.user import User

URL = "/teacher/classes/1/grades"


def auth(uid):
    return {"Authorization": "Bearer " + create_access_token({"id": uid}, timedelta(minutes=5))}


@pytest.fixture
def api(sqlite_engine, monkeypatch):
    factory = sessionmaker(bind=sqlite_engine)
    now = center_local_now()
    with factory.begin() as db:
        db.add(User(id=1, full_name="[TEST] Cô", role=UserRole.TEACHER, phone_number="0900000001",
                    hashed_password="unused", must_change_password=False))
        for uid, name in [(2, "[TEST] An"), (3, "[TEST] Bình"), (4, "[TEST] Chi")]:
            db.add(User(id=uid, full_name=name, role=UserRole.STUDENT, phone_number=f"090000000{uid}",
                        hashed_password="unused", must_change_password=False))
        db.flush()
        for uid in (2, 3, 4):
            db.add(Student(user_id=uid, grade=12))
        db.add(Class(id=1, name="[TEST] 12A", grade=12, default_capacity=10, starts_at=now - timedelta(days=60)))
        db.add(Class(id=2, name="[TEST] 12B", grade=12, default_capacity=10, starts_at=now - timedelta(days=60)))
        db.flush()
        # An và Bình đang học 12A; Chi đã chuyển sang 12B nên không còn trong bảng điểm 12A.
        db.add_all([
            ClassEnrollment(student_id=2, class_id=1, starts_at=now - timedelta(days=30)),
            ClassEnrollment(student_id=3, class_id=1, starts_at=now - timedelta(days=30)),
            ClassEnrollment(student_id=4, class_id=1, starts_at=now - timedelta(days=30), ends_at=now - timedelta(days=1)),
            ClassEnrollment(student_id=4, class_id=2, starts_at=now - timedelta(days=1)),
        ])
        db.add(ExamPaper(id=1, created_by=1, title="[TEST] Đề", kind="structured", structure={},
                         structure_hash="abc", created_at=now))
        db.flush()

        def exam(eid, *, status="published", closes=timedelta(days=-1)):
            db.add(Exam(id=eid, title=f"[TEST] Kỳ {eid}", created_by=1, status=status, paper_id=1, created_at=now,
                        opens_at=now - timedelta(days=10 - eid), closes_at=now + closes, duration_minutes=60))
            db.flush()

        exam(1)                                  # đã đóng
        exam(2, closes=timedelta(days=1))        # còn mở
        exam(3, status="cancelled")              # đã hủy: không hiện
        exam(4)                                  # chỉ giao cho lớp 12B: không hiện
        for eid in (1, 2, 3):
            db.add(ExamParticipant(exam_id=eid, student_id=2, added_via="class", class_id=1))
        db.add(ExamParticipant(exam_id=1, student_id=3, added_via="class", class_id=1))
        db.add(ExamParticipant(exam_id=4, student_id=4, added_via="class", class_id=2))
        # An làm kỳ 1 hai lượt: lượt 2 (14/20) là lượt tính điểm. An đang làm kỳ 2. Bình không nộp kỳ 1.
        for no, score in [(1, 20), (2, 14)]:
            db.add(ExamAttempt(exam_id=1, student_id=2, attempt_no=no, started_at=now - timedelta(days=5),
                               deadline_at=now, answers={}, score=score, max_score=20, status="submitted",
                               submitted_at=now - timedelta(days=5)))
        db.add(ExamAttempt(exam_id=2, student_id=2, attempt_no=1, started_at=now, deadline_at=now + timedelta(hours=1),
                           answers={}, status="in_progress"))
    monkeypatch.setitem(app.dependency_overrides, get_session_factory, lambda: factory)
    with TestClient(app, headers=auth(1)) as client:
        yield client, factory


def test_private_exam_and_week_export_across_years(api):
    client, factory = api
    with factory.begin() as db:
        participant = db.get(ExamParticipant, (1, 2))
        participant.class_id = None
        participant.added_via = "student"
        start = db.get(Exam, 1).opens_at
        for sid, moment in [(1, start), (2, start - timedelta(days=366))]:
            db.add(ClassSession(id=sid, class_id=sid, teaching_week=1, topic="Test", starts_at=moment,
                                ends_at=moment + timedelta(hours=1), attendance_note=f"note-{sid}"))
        db.flush()
        db.add(SessionAttendanceNote(session_id=1, student_id=3, note="individual"))
    url = "/teacher/reports/classes"
    month = start.strftime("%Y-%m")
    assert next(s for s in client.get(URL).json()["students"] if s["full_name"].endswith("An"))["average"] == 7
    for path in [url, url + "/1/sessions/1/grades"]:
        data = client.get(path, params={"month": month, "class_id": 1}).json()
        assert next(s for s in data["current"]["students"] if s["name"].endswith("An"))["score"] == 7
    assert len(client.get(url + "/weeks", params={"class_id": [1, 2]}).json()) == 2
    response = client.get(url + "/export", params={"class_id": [1, 2], "month": month, "week": 1,
                          "sections": ["grades", "attendance", "notes"], "file_type": "xlsx"})
    assert response.status_code == 200
    book = load_workbook(BytesIO(response.content))
    values = [value for sheet in book for row in sheet.values for value in row]
    assert "note-1" in values and "note-2" not in values
    assert 7 in values and "Vắng" in values and values.count("individual") == 1


def test_existing_grades_before_form_migration(api):
    client, factory = api
    from app.models.score_form import ScoreMark
    with factory.begin() as db:
        ScoreMark.__table__.drop(db.connection())
    assert len(client.get(URL).json()["exams"]) == 2
    assert client.get("/student/score-forms", headers=auth(2)).json() == []
    params = {"month": center_local_now().strftime("%Y-%m"), "class_id": 1}
    assert client.get("/teacher/reports/classes", params=params).status_code == 200


def test_delete_score_form_guards(api):
    client, factory = api
    now = center_local_now()
    with factory.begin() as db:
        db.add(ClassSession(id=1, class_id=1, teaching_week=1, topic="Test",
                            starts_at=now - timedelta(hours=2), ends_at=now - timedelta(hours=1)))
        db.flush()
        db.add(SessionAttendance(session_id=1, student_id=2))
    url = "/teacher/score-forms/1"
    student = "/student/score-forms/1"

    def create():
        assert client.post(url + "/items", json={"version": 0, "titles": ["A", "B"]}).status_code == 204
        return [item["id"] for item in client.get(url).json()["items"]]

    def remove(data):
        return client.request("DELETE", url, json=data).status_code

    old = {"version": 1, "first_item": create()[0]}
    assert client.request("DELETE", url, headers=auth(2), json=old).status_code == 403
    assert remove(old) == 204
    items = create()
    assert remove(old) == 409
    current = {"version": 1, "first_item": items[0]}
    assert client.put(student, headers=auth(2), json={
        "items": items, "previous": [None, None], "scores": [0, None],
    }).status_code == 204
    assert remove(current) == 409
    current["version"] = 2
    assert remove(current) == 409
    assert client.get(url).json()["marked_students"] == 1
    assert remove(dict(current, confirmed_students=1)) == 204
    assert client.get(student, headers=auth(2)).status_code == 404
    assert client.get(url).json()["items"] == []
    with factory.begin() as db:
        assert db.get(SessionAttendance, (1, 2)) is not None


def test_score_form(api):
    client, factory = api
    now = center_local_now()
    with factory.begin() as db:
        start = now - timedelta(hours=2)
        db.add(ClassSession(id=1, class_id=1, teaching_week=1, topic="Test", starts_at=start,
                            ends_at=now - timedelta(hours=1)))
        db.flush()
        db.add(SessionAttendance(session_id=1, student_id=2))
    teacher = "/teacher/score-forms/1"
    student = "/student/score-forms/1"
    create = {"version": 0, "titles": ["A", "B"]}
    assert client.post(teacher + "/items", json=create, headers=auth(2)).status_code == 403
    assert client.post(teacher + "/items", json=create).status_code == 204
    assert client.post(teacher + "/items", json=create).status_code == 409
    assert client.get(student, headers=auth(3)).status_code == 404
    assert client.get("/student/score-forms", headers=auth(2)).json()[0]["id"] == 1
    data = client.get(student, headers=auth(2)).json()
    change = {"items": [item["id"] for item in data["items"]], "previous": [None, None], "scores": [8, None]}
    assert client.put(student, headers=auth(2), json={**change, "scores": [11, None]}).status_code == 422
    assert client.put(student, headers=auth(2), json=change).status_code == 204
    assert client.put(student, headers=auth(2), json=change).status_code == 409
    assert len(client.get(URL).json()["exams"]) == 2
    assert client.post(teacher + "/close", json={"first_item": change["items"][0], "version": 1, "present": [2]}).status_code == 409
    assert client.post(teacher + "/close", json={"first_item": change["items"][0], "version": 2, "present": [2]}).status_code == 204
    assert client.request("DELETE", teacher, json={
        "first_item": change["items"][0], "version": 3, "confirmed_students": 1,
    }).status_code == 409
    assert client.get(student, headers=auth(2)).json()["scores"] == [8, 0]
    assert client.put(student, headers=auth(2), json=change).status_code == 409
    change.update(previous=[8, 0], scores=[8, 9])
    assert client.put(teacher + "/students/2", json=change).status_code == 204
    assert client.get(student, headers=auth(2)).json()["scores"] == [8, 9]
    rows = {s["id"]: s for s in client.get(URL).json()["students"]}
    assert rows[2]["average"] == 8 and rows[3]["average"] is None
    report = "/teacher/reports/classes"
    params = {"month": start.strftime("%Y-%m"), "class_id": 1}
    for path in [report + "/1/sessions/1/grades", report]:
        result = client.get(path, params=params).json()
        assert [c["score"] for c in result["cells"]["2"] if c["exam_id"] < 0] == [8, 9]
    export = client.get(report + "/export", params={**params, "session_id": 1, "sections": ["grades"], "file_type": "xlsx"})
    assert export.status_code == 200
    book = load_workbook(BytesIO(export.content))
    assert any(row[-1] == 8.5 for row in book["Điểm trung bình"].values)
    from app.modules.students.teacher.results.repository import StudentResultsRepository
    from app.modules.students.teacher.results.service import StudentResultsService
    with factory.begin() as db:
        results = StudentResultsService(StudentResultsRepository(db))
        assert results.get(1, 2).average == 8
        directory = [{"id": 2}]
        results.enrich_directory(1, directory)
        assert directory[0]["average_score"] == 8
        db.delete(db.get(SessionAttendance, (1, 2)))
    assert client.get(student, headers=auth(2)).status_code == 404
    assert len(client.get(URL).json()["exams"]) == 2


def test_class_grades_matrix(api):
    client, _ = api
    data = client.get(URL).json()
    assert data["name"] == "[TEST] 12A"
    assert [e["id"] for e in data["exams"]] == [1, 2]
    rows = {s["full_name"]: s for s in data["students"]}
    assert set(rows) == {"[TEST] An", "[TEST] Bình"}

    an = {c["exam_id"]: c for c in rows["[TEST] An"]["cells"]}
    assert an[1] == {"exam_id": 1, "status": "scored", "score": 7.0}
    assert an[2]["status"] == "in_progress" and an[2]["score"] is None
    assert rows["[TEST] An"]["average"] == 7.0 and not rows["[TEST] An"]["needs_attention"]

    binh = {c["exam_id"]: c["status"] for c in rows["[TEST] Bình"]["cells"]}
    assert binh == {1: "missing", 2: "not_assigned"}
    assert rows["[TEST] Bình"]["average"] is None


def test_class_grades_access_and_missing_class(api):
    client, _ = api
    assert client.get(URL, headers=auth(2)).status_code == 403
    assert client.get("/teacher/classes/999/grades").status_code == 404


def test_low_average_needs_attention(api):
    client, factory = api
    with factory.begin() as db:
        db.add(ExamParticipant(exam_id=2, student_id=3, added_via="class", class_id=1))
        db.add(ExamAttempt(exam_id=2, student_id=3, attempt_no=1, started_at=center_local_now(),
                           deadline_at=center_local_now(), answers={}, score=3, max_score=10,
                           status="auto_submitted", submitted_at=center_local_now()))
    binh = next(s for s in client.get(URL).json()["students"] if s["full_name"] == "[TEST] Bình")
    assert {c["exam_id"]: c["status"] for c in binh["cells"]} == {1: "missing", 2: "scored"}
    assert binh["average"] == 3.0 and binh["needs_attention"]
