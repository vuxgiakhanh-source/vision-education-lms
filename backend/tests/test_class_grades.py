import asyncio
import json
from datetime import timedelta
from io import BytesIO

import pytest
from fastapi.testclient import TestClient
from openpyxl import load_workbook
from sqlalchemy.orm import sessionmaker

from app.core.changes import topics_for
from app.core.clock import center_local_now
from app.core.enums.user_role import UserRole
from app.core.security import create_access_token
from app.database.database import get_session_factory
from app.main import app
from app.models.assistant_shift import AssistantShift
from app.models.classroom import Class, ClassEnrollment
from app.models.exam import Exam, ExamParticipant
from app.models.exam_attempt import ExamAttempt
from app.models.exam_paper import ExamPaper
from app.models.schedule import (
    ClassSession,
    SessionAbsence,
    SessionAttendance,
    SessionAttendanceNote,
    SessionsTransfer,
)
from app.models.score_form import ScoreForm, ScoreItem, ScoreMark
from app.models.student import Student
from app.models.user import User

URL = "/teacher/classes/1/grades"


def test_report_refresh_keeps_student_notifications_private():
    assert topics_for("/student/attendance/{session_id}/check-in", actor=42) == ("reports", "attendance-42")
    assert "reports" in topics_for("/student/exams/{exam_id}/start", actor=42)
    assert topics_for("/student/exams/attempts/{attempt_id}/submit", actor=42) == ("monitor", "reports", "scores-42")
    assert "reports" not in topics_for("/student/exams/attempts/{attempt_id}/answers", actor=42)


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


def test_teacher_tabs_share_poll_and_survive_disconnect():
    from app.core.realtime import shared_tick

    async def exercise():
        calls = []

        def read():
            calls.append(1)
            return 42

        tabs = [asyncio.create_task(shared_tick(("teacher", 1), read, 0.01)) for _ in range(10)]
        await asyncio.sleep(0)
        tabs[0].cancel()
        results = await asyncio.gather(*tabs, shared_tick(("teacher", 2), read, 0), return_exceptions=True)
        assert isinstance(results[0], asyncio.CancelledError)
        assert results[1:] == [42] * 10
        assert len(calls) == 2
        assert await shared_tick(("teacher", 1), read, 0) == 42
        assert len(calls) == 3

    asyncio.run(exercise())


def test_score_stream_access_and_payload(api, monkeypatch):
    client, factory = api
    monkeypatch.setattr("app.core.realtime.TICKS", 0)
    student = "/student/score-forms/stream"
    teacher = "/teacher/score-forms/1/stream"
    assert client.get(student).status_code == 403
    assert client.get(teacher, headers=auth(2)).status_code == 403
    assert client.get(teacher).status_code == 404
    with factory.begin() as db:
        now = center_local_now()
        db.add(ClassSession(id=1, class_id=1, teaching_week=1, topic="Test",
                            starts_at=now, ends_at=now + timedelta(hours=1)))
        db.flush()
        db.add(SessionAttendance(session_id=1, student_id=2))
    assert client.post("/teacher/score-forms/1/items", json={"version": 0, "titles": ["A"]}).status_code == 204
    monkeypatch.setattr("app.modules.classes.score_forms.router.STREAM_SECONDS", 0)
    monkeypatch.setattr("app.modules.classes.score_forms.router.BATCH_SECONDS", 0)
    response = client.get(teacher)
    assert response.headers["content-type"].startswith("text/event-stream")
    assert json.loads(response.text.removeprefix("data: ")) == client.get("/teacher/score-forms/1").json()

    # A revoked teacher session must not receive the next version of the grade sheet.
    from app.modules.classes.score_forms.exceptions import FormUnavailable
    from app.modules.classes.score_forms.router import service
    with factory() as db:
        with pytest.raises(FormUnavailable):
            service(db, assistant=None).view(1, teacher=1, access_version=99)

    def read(uid):
        response = client.get(student, headers=auth(uid))
        assert response.headers["content-type"].startswith("text/event-stream")
        return json.loads(response.text.removeprefix("data: "))

    data = read(2)
    assert data == client.get("/student/score-forms", headers=auth(2)).json()
    assert set(data[0]) == {"id", "starts_at", "name", "closed_at", "last_item"}
    assert read(3) == []
    from app.modules.classes.score_forms.router import _read_batch
    state, lists = _read_batch(factory, [(2, None), (3, None)])
    assert list(state) == [2]
    assert list(lists) == [(2, 0)]
    assert _read_batch(factory, [(2, state[2])])[1] == {}
    from app.modules.classes.score_forms.router import _read_sheets
    own = "/student/score-forms/1"
    assert client.get(own + "/stream").status_code == 403
    assert client.get(own + "/stream", headers=auth(3)).text == "data: null\n\n"
    sheet = client.get(own, headers=auth(2)).json()
    assert _read_sheets(factory, {(2, 0), (2, 99), (3, 0)}, 1) == {(2, 0): sheet}
    assert client.put("/teacher/score-forms/1/students/2", json={
        "items": [sheet["items"][0]["id"]], "previous": [None], "scores": [0],
    }).status_code == 204
    updated = client.get(own + "/stream", headers=auth(2))
    assert json.loads(updated.text.removeprefix("data: ")) == {**sheet, "scores": [0]}
    with factory.begin() as db:
        db.delete(db.get(SessionAttendance, (1, 2)))
    assert _read_batch(factory, [(2, state[2])]) == ({}, {})
    assert _read_sheets(factory, {(2, 0)}, 1) == {}


def test_score_list_tracks_lesson_metadata_and_closed_attendance(api):
    from app.modules.classes.score_forms.router import _read_batch

    client, factory = api
    now = center_local_now().replace(microsecond=0)
    with factory.begin() as db:
        db.add(ClassSession(id=1, class_id=1, teaching_week=1, topic="Test",
                            starts_at=now, ends_at=now + timedelta(hours=1)))
        db.flush()
        db.add(SessionAttendance(session_id=1, student_id=2))
    assert client.post("/teacher/score-forms/1/items", json={"version": 0, "titles": ["A"]}).status_code == 204
    state, _ = _read_batch(factory, [(2, None)])
    with factory.begin() as db:
        db.get(Class, 1).name = "Tên mới"
    renamed, lists = _read_batch(factory, [(2, state[2]), (3, {})])
    assert renamed != state
    assert list(lists) == [(2, 0)]
    assert lists[2, 0][0]["name"] == "Tên mới"
    with factory.begin() as db:
        db.get(ClassSession, 1).starts_at = now + timedelta(minutes=5)
    moved, lists = _read_batch(factory, [(2, renamed[2])])
    assert lists[2, 0][0]["starts_at"] == now + timedelta(minutes=5)
    with factory.begin() as db:
        db.get(ScoreForm, 1).closed_at = now
    closed, lists = _read_batch(factory, [(2, moved[2])])
    assert lists[2, 0][0]["closed_at"] == now
    assert _read_batch(factory, [(2, closed[2])])[1] == {}
    with factory.begin() as db:
        db.add(SessionAttendance(session_id=1, student_id=3))
        db.delete(db.get(SessionAttendance, (1, 2)))
    changed, lists = _read_batch(factory, [(2, closed[2]), (3, {})])
    assert 2 not in changed and list(lists) == [(3, 0)]
    assert lists[3, 0][0]["closed_at"] == now
    with factory.begin() as db:
        db.get(User, 3).is_active = False
    assert _read_batch(factory, [(3, changed[3])]) == ({}, {})


def test_score_batch_keeps_stale_and_absent_rows_out_of_commit(api):
    from app.modules.classes.score_forms.exceptions import FormConflict, FormUnavailable
    from app.modules.classes.score_forms.router import _save_scores
    from app.modules.classes.score_forms.schemas import Submission

    client, factory = api
    now = center_local_now()
    with factory.begin() as db:
        db.add(ClassSession(id=1, class_id=1, teaching_week=1, topic="Test",
                            starts_at=now, ends_at=now + timedelta(hours=1)))
        db.flush()
        db.add_all([SessionAttendance(session_id=1, student_id=uid) for uid in (2, 3)])
    url = "/teacher/score-forms/1"
    assert client.post(url + "/items", json={"version": 0, "titles": ["A"]}).status_code == 204
    item = client.get(url).json()["items"][0]["id"]
    first = Submission(items=[item], previous=[None], scores=[0])
    assert _save_scores(factory, 1, {2: first, 3: first}) == {}
    update = Submission(items=[item], previous=[0], scores=[8.5])
    errors = _save_scores(factory, 1, {2: first, 3: update, 4: first})
    assert set(errors) == {2, 4}
    assert isinstance(errors[2], FormConflict) and isinstance(errors[4], FormUnavailable)
    assert client.get(url).json()["version"] == 4
    for uid, score in [(2, 0), (3, 8.5)]:
        assert client.get("/student/score-forms/1", headers=auth(uid)).json()["scores"] == [score]


def assign_assistants(db, start):
    for uid in (5, 6):
        db.add(User(id=uid, full_name=f"[TEST] Trợ giảng {uid}", role=UserRole.TEACHING_ASSISTANT,
                    phone_number=f"090000000{uid}", hashed_password="unused", must_change_password=False))
    db.flush()
    for class_id, uid in [(1, 5), (2, 6)]:
        group = db.get(Class, class_id)
        group.assistant_id = uid
        group.assigned_at = start - timedelta(days=1)


@pytest.fixture
def score_form_assistants(api):
    client, factory = api
    start = center_local_now() - timedelta(minutes=10)
    with factory.begin() as db:
        assign_assistants(db, start)
        db.add(ClassSession(id=1, class_id=1, teaching_week=1, topic="Test",
                            starts_at=start, ends_at=start + timedelta(hours=1)))
        db.flush()
        db.add(SessionAttendance(session_id=1, student_id=2))
    return client, factory


def test_duty_assistant_can_create_score_form(score_form_assistants):
    client, factory = score_form_assistants
    url = "/teacher/score-forms/1"
    assert client.get(url, headers=auth(5)).json()["permissions"] == {
        "can_add_items": True, "can_edit_scores": False, "can_close": False, "can_delete": False,
    }
    response = client.post(url + "/items", headers=auth(5), json={"version": 0, "titles": ["A"]})
    assert response.status_code == 204
    with factory() as db:
        assert db.get(ScoreForm, 1).teacher_id == 5


@pytest.mark.parametrize("suffix", ["", "/stream"], ids=["view", "stream"])
def test_other_class_assistant_cannot_read_roster_before_score_form_exists(
    score_form_assistants, monkeypatch, suffix
):
    client, _ = score_form_assistants
    monkeypatch.setattr("app.core.realtime.TICKS", 0)
    response = client.get("/teacher/score-forms/1" + suffix, headers=auth(6))
    contains_student = "[TEST] An" in response.text
    assert (response.status_code, contains_student) == (404, False)


def test_other_class_assistant_cannot_create_score_form(score_form_assistants):
    client, factory = score_form_assistants
    response = client.post("/teacher/score-forms/1/items", headers=auth(6),
                           json={"version": 0, "titles": ["A"]})
    with factory() as db:
        created = db.get(ScoreForm, 1) is not None
        item_count = db.query(ScoreItem).filter_by(session_id=1).count()
    assert (response.status_code, created, item_count) == (404, False, 0)


@pytest.fixture
def out_of_scope_form(score_form_assistants):
    client, factory = score_form_assistants
    # Phiếu đã tạo sai phạm vi trước khi sửa R01. Người tạo không trực buổi này.
    with factory.begin() as db:
        db.add(ScoreForm(session_id=1, teacher_id=6))
        db.flush()
        db.add(ScoreItem(id=1, session_id=1, title="A"))
    return client, factory


def test_other_class_assistant_cannot_score_even_as_form_creator(out_of_scope_form):
    client, factory = out_of_scope_form
    response = client.put("/teacher/score-forms/1/students/2", headers=auth(6),
                          json={"items": [1], "previous": [None], "scores": [8]})
    with factory() as db:
        mark = db.get(ScoreMark, (1, 2))
        score = mark.score if mark else None
        version = db.get(ScoreForm, 1).version
    assert (response.status_code, score, version) == (404, None, 1)


@pytest.mark.parametrize("method, suffix, data", [
    ("POST", "/close", {"present": [2]}),
    ("DELETE", "", {"confirmed_students": 0}),
])
def test_out_of_scope_creator_cannot_close_or_delete_form(out_of_scope_form, method, suffix, data):
    client, factory = out_of_scope_form
    response = client.request(method, "/teacher/score-forms/1" + suffix, headers=auth(6),
                              json={"first_item": 1, "version": 1, **data})
    assert response.status_code == 404
    with factory() as db:
        form = db.get(ScoreForm, 1)
        assert form is not None and form.closed_at is None and form.version == 1
        assert db.get(ScoreItem, 1) is not None


def test_score_form_stream_stops_when_duty_changes(score_form_assistants, monkeypatch):
    client, factory = score_form_assistants
    url = "/teacher/score-forms/1"
    with factory.begin() as db:
        lesson = db.get(ClassSession, 1)
        lesson.starts_at = center_local_now() + timedelta(hours=1)
        lesson.ends_at = lesson.starts_at + timedelta(hours=1)
        db.delete(db.get(SessionAttendance, (1, 2)))

    async def hand_over_before_next_read(key, read, interval):
        with factory.begin() as db:
            db.add(AssistantShift(session_id=1, assistant_id=6, kind="cover"))
        return read()

    monkeypatch.setattr("app.core.realtime.TICKS", 1)
    monkeypatch.setattr("app.core.realtime.shared_tick", hand_over_before_next_read)
    response = client.get(url + "/stream", headers=auth(5))
    assert response.status_code == 200
    initial, last = response.text.strip().split("\n\n")
    assert json.loads(initial.removeprefix("data: "))["rows"]
    assert last == "data: refresh"
    assert client.get(url, headers=auth(5)).status_code == 404
    assert client.get(url, headers=auth(6)).status_code == 200


@pytest.mark.parametrize("creator, editor", [(5, 1), (1, 5), (5, 6)])
def test_shared_score_form_by_duty(score_form_assistants, monkeypatch, creator, editor):
    client, factory = score_form_assistants
    url = "/teacher/score-forms/1"
    if editor == 6:
        # The primary assistant prepared the form before the cover shift started.
        with factory.begin() as db:
            db.add(ScoreForm(session_id=1, teacher_id=creator))
            db.flush()
            db.add(ScoreItem(id=1, session_id=1, title="A"))
            db.add(AssistantShift(session_id=1, assistant_id=editor, kind="cover"))
        assert client.get(url, headers=auth(creator)).status_code == 404
    else:
        assert client.post(url + "/items", headers=auth(creator),
                           json={"version": 0, "titles": ["A"]}).status_code == 204
    with factory.begin() as db:
        db.add(SessionAbsence(session_id=1, student_id=3))

    headers = auth(editor)
    response = client.get(url, headers=headers)
    assert response.status_code == 200
    sheet = response.json()
    assert sheet["permissions"] == {
        "can_add_items": True, "can_edit_scores": True, "can_close": True, "can_delete": editor in (1, 5),
    }
    monkeypatch.setattr("app.core.realtime.TICKS", 0)
    stream = client.get(url + "/stream", headers=headers)
    assert stream.status_code == 200
    assert json.loads(stream.text.removeprefix("data: ")) == sheet
    first = sheet["items"][0]["id"]
    assert client.post(url + "/items", headers=headers, json={
        "version": sheet["version"], "first_item": first, "titles": ["B"],
    }).status_code == 204
    items = client.get(url, headers=headers).json()["items"]
    change = {"items": [item["id"] for item in items], "previous": [None, None], "scores": [8, 9]}
    assert client.put(url + "/students/2", headers=headers, json=change).status_code == 204
    assert client.put(url + "/students/2", headers=auth(1), json=change).status_code == 409
    correction = {**change, "previous": [8, 9], "scores": [7, 9]}
    assert client.put(url + "/students/2", headers=headers, json=correction).status_code == 204
    assert client.post(url + "/close", headers=headers, json={
        "version": 4, "first_item": first, "present": [2],
    }).status_code == 204
    closed = client.get(url, headers=headers).json()
    assert closed["permissions"] == {
        "can_add_items": False, "can_edit_scores": editor in (1, 5), "can_close": False, "can_delete": False,
    }
    stream = client.get(url + "/stream", headers=headers)
    assert json.loads(stream.text.removeprefix("data: ")) == closed
    assert "permissions" not in client.get("/student/score-forms/1", headers=auth(2)).json()
    with factory() as db:
        form = db.get(ScoreForm, 1)
        assert form.teacher_id == creator and form.closed_at is not None
        assert db.get(ScoreMark, (first, 2)).score == 7


@pytest.mark.parametrize("method, suffix, data", [
    ("DELETE", "", {"version": 1, "first_item": 1}),
    ("POST", "/close", {"version": 1, "first_item": 1, "present": [2]}),
    ("PUT", "/students/2", {"items": [1], "previous": [None], "scores": [7]}),
])
def test_student_cannot_manage_staff_score_form(score_form_assistants, method, suffix, data):
    client, _ = score_form_assistants
    response = client.request(method, "/teacher/score-forms/1" + suffix, headers=auth(2), json=data)
    assert response.status_code == 403


# Trợ giảng phụ trách lớp (5) xóa được như giáo viên; trợ giảng nhận làm thay (6) thì không.
@pytest.mark.parametrize("helper, allowed", [(5, True), (6, False)])
def test_cover_assistant_cannot_delete_open_form(score_form_assistants, helper, allowed):
    client, factory = score_form_assistants
    url = "/teacher/score-forms/1"
    if helper == 6:
        with factory.begin() as db:
            db.add(AssistantShift(session_id=1, assistant_id=6, kind="cover"))
    assert client.post(url + "/items", headers=auth(helper), json={"version": 0, "titles": ["A"]}).status_code == 204
    first = client.get(url, headers=auth(helper)).json()["items"][0]["id"]
    data = {"version": 1, "first_item": first, "confirmed_students": 0}
    assert client.request("DELETE", url, headers=auth(helper), json=data).status_code == (204 if allowed else 403)
    if not allowed:
        assert client.request("DELETE", url, headers=auth(1), json=data).status_code == 204
    with factory() as db:
        assert db.get(ScoreForm, 1) is None


@pytest.mark.parametrize("helper", [5, 6])
def test_only_teacher_or_class_assistant_corrects_closed_form(score_form_assistants, helper):
    client, factory = score_form_assistants
    url = "/teacher/score-forms/1"
    with factory.begin() as db:
        db.add(SessionAbsence(session_id=1, student_id=3))
        if helper == 6:
            db.add(AssistantShift(session_id=1, assistant_id=6, kind="cover"))
    assert client.post(url + "/items", headers=auth(helper), json={"version": 0, "titles": ["A"]}).status_code == 204
    first = client.get(url, headers=auth(helper)).json()["items"][0]["id"]
    close = {"version": 1, "first_item": first, "present": [2]}
    assert client.post(url + "/close", headers=auth(helper), json=close).status_code == 204
    change = {"items": [first], "previous": [0], "scores": [9]}
    if helper == 5:
        assert client.put(url + "/students/2", headers=auth(5), json=change).status_code == 204
        assert client.get("/student/score-forms/1", headers=auth(2)).json()["scores"] == [9]
        return
    assert client.put(url + "/students/2", headers=auth(6), json=change).status_code == 403
    with factory() as db:
        assert db.get(ScoreMark, (first, 2)) is None
        assert db.get(ScoreForm, 1).version == 2
    assert client.put(url + "/students/2", headers=auth(1), json=change).status_code == 204
    assert client.get("/student/score-forms/1", headers=auth(2)).json()["scores"] == [9]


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
    notices = client.get("/notifications", headers=auth(2)).json()["items"]
    assert [n["title"] for n in notices] == ["Điểm đã được điều chỉnh", "Có điểm mới"]
    assert not client.get("/notifications", headers=auth(3)).json()["items"]
    rows = {s["id"]: s for s in client.get(URL).json()["students"]}
    assert rows[2]["average"] == 8 and rows[3]["average"] == 0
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


def test_month_summary_matches_matrix_with_retake_missing_and_active_attempt(api):
    client, factory = api
    with factory.begin() as db:
        opened = db.get(Exam, 1).opens_at
        for uid in range(10, 30):
            db.add(User(id=uid, full_name=f"Student {uid}", role=UserRole.STUDENT,
                        phone_number=f"09000000{uid}", hashed_password="unused", must_change_password=False))
        db.flush()
        db.add_all(Student(user_id=uid, grade=12) for uid in range(10, 30))
        db.flush()
        db.add_all(ClassEnrollment(student_id=uid, class_id=1, starts_at=opened) for uid in range(10, 30))
    url = "/teacher/reports/classes"
    params = {"month": opened.strftime("%Y-%m"), "class_id": 1}
    full = client.get(url, params=params).json()
    assert full["cells"] and full["exams"]
    params["summary"] = True
    for encoding in ("gzip", "gzip;q=0"):
        response = client.get(url, params=params, headers={"Accept-Encoding": encoding})
        assert response.status_code == 200
        assert response.headers.get("content-encoding") == ("gzip" if encoding == "gzip" else None)
        assert response.json() == {key: full[key] for key in ("current", "previous", "trend")}
    assert client.get(url, params=params, headers=auth(2)).status_code == 403
    for path in ("/teacher/students", "/teacher/classes/1/students"):
        compressed = client.get(path, headers={"Accept-Encoding": "gzip"})
        plain = client.get(path, headers={"Accept-Encoding": "identity"})
        assert compressed.status_code == plain.status_code == 200
        assert compressed.headers["cache-control"] == "no-store"
        assert compressed.headers["content-encoding"] == "gzip"
        assert "content-encoding" not in plain.headers
        assert compressed.json() == plain.json()
        assert client.get(path, headers=auth(2)).status_code == 403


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
    assert rows["[TEST] Bình"]["average"] == 0 and rows["[TEST] Bình"]["needs_attention"]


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
    assert binh["average"] == 1.5 and binh["needs_attention"]


def screens(client, class_id, student_id, month):
    """Điểm trung bình của một em ở năm màn: bảng điểm, danh sách lớp, danh sách học sinh, hồ sơ và báo cáo tháng."""
    def pick(rows):
        return next(row for row in rows if row["id"] == student_id)
    grades = client.get(f"/teacher/classes/{class_id}/grades").json()["students"]
    roster = client.get(f"/teacher/classes/{class_id}/students").json()["members"]
    report = client.get("/teacher/reports/classes", params={"month": month, "class_id": class_id}).json()
    summary = client.get("/teacher/reports/classes", params={
        "month": month, "class_id": class_id, "summary": True,
    })
    assert summary.status_code == 200, summary.text
    assert summary.json() == {key: report[key] for key in ("current", "previous", "trend")}
    return [pick(grades)["average"], pick(roster)["average_score"],
            pick(client.get("/teacher/students").json())["average_score"],
            client.get(f"/teacher/students/{student_id}/results").json()["average"],
            pick(report["current"]["students"])["score"]]


@pytest.mark.parametrize("creator, viewer", [(5, 1), (1, 5), (6, 5)])
def test_posted_scores_follow_home_class_on_all_screens(score_form_assistants, creator, viewer):
    client, factory = score_form_assistants
    with factory.begin() as db:
        # Isolate classroom scores from online exams and their separate visibility rules.
        db.get(Exam, 1).status = "cancelled"
        month = db.get(ClassSession, 1).starts_at.strftime("%Y-%m")
        db.add(SessionAbsence(session_id=1, student_id=3))
        if creator == 6:
            db.add(AssistantShift(session_id=1, assistant_id=6, kind="cover"))
    url = "/teacher/score-forms/1"
    headers = auth(creator)
    assert client.post(url + "/items", headers=headers, json={"version": 0, "titles": ["KT"]}).status_code == 204
    item = client.get(url, headers=headers).json()["items"][0]["id"]
    assert client.put(url + "/students/2", headers=headers, json={
        "items": [item], "previous": [None], "scores": [8],
    }).status_code == 204
    client.headers.update(auth(viewer))
    assert screens(client, 1, 2, month) == [None] * 5
    assert client.post(url + "/close", headers=headers, json={
        "version": 2, "first_item": item, "present": [2],
    }).status_code == 204
    assert screens(client, 1, 2, month) == [8] * 5
    assert client.get(URL, headers=auth(6)).status_code == 404
    assert client.get("/teacher/students/2/results", headers=auth(6)).status_code == 404


@pytest.mark.parametrize("direct", [False, True])
def test_online_scores_and_alerts_follow_class_not_creator(score_form_assistants, direct):
    client, factory = score_form_assistants
    now = center_local_now().replace(microsecond=0)
    with factory.begin() as db:
        # Bình missed the first exam and scored 6 on the assistant's exam.
        first = db.get(Exam, 1)
        first.opens_at = now.replace(hour=0, minute=0, second=0, microsecond=0)
        first.closes_at = now
        second = db.get(Exam, 2)
        second.created_by = 5
        second.opens_at = now
        if direct:
            db.get(ExamParticipant, (1, 3)).class_id = None
            db.get(ExamParticipant, (1, 3)).added_via = "student"
        db.add(ExamParticipant(exam_id=2, student_id=3, added_via="student" if direct else "class",
                               class_id=None if direct else 1))
        db.add(ExamAttempt(exam_id=2, student_id=3, attempt_no=1, started_at=now, deadline_at=now,
                           answers={}, score=12, max_score=20, status="submitted", submitted_at=now))
    # Student history includes the submitted attempt, not a fabricated attempt for the missed exam.
    own = client.get("/student/exams/scores", headers=auth(3)).json()
    assert [(float(s["score"]), float(s["max_score"])) for s in own] == [(12, 20)]
    for viewer in (1, 5):
        client.headers.update(auth(viewer))
        assert screens(client, 1, 3, now.strftime("%Y-%m")) == [3] * 5
        profile = client.get("/teacher/students/3/results").json()
        assert profile["counted"] == 2 and profile["needs_attention"]
        assert {a["exam_id"]: a["normalized"] for a in profile["attempts"]} == {1: 0, 2: 6}
        alerts = client.get("/teacher/dashboard/attention").json()["students"]
        assert any(s["id"] == 3 and s["score_warning"] for s in alerts)
    assert client.get(URL, headers=auth(6)).status_code == 404
    assert client.get("/teacher/students/3/results", headers=auth(6)).status_code == 404
    alerts = client.get("/teacher/dashboard/attention", headers=auth(6)).json()["students"]
    assert all(s["id"] != 3 for s in alerts)

    from app.modules.notifications.teacher import _attention_messages

    with factory() as db:
        roles = {1: UserRole.TEACHER, 5: UserRole.TEACHING_ASSISTANT, 6: UserRole.TEACHING_ASSISTANT}
        messages = list(_attention_messages(db, roles, center_local_now()))
        recipients = [m[0] for m in messages if m[4] == "/teacher-students?q=HS3" and "dưới 7" in m[3]]
        assert sorted(recipients) == [1, 5]


@pytest.mark.parametrize("direct", [False, True])
def test_online_scores_stay_with_original_class_after_transfer(score_form_assistants, direct):
    client, factory = score_form_assistants
    now = center_local_now().replace(microsecond=0)
    with factory.begin() as db:
        # Chi joined class 2 yesterday. The author now manages class 2, not class 1.
        db.get(Exam, 4).status = "cancelled"
        for eid in (1, 2):
            db.get(Exam, eid).created_by = 6
            db.add(ExamParticipant(exam_id=eid, student_id=4, added_via="student" if direct else "class",
                                   class_id=None if direct else 1))
        db.add(ExamAttempt(exam_id=2, student_id=4, attempt_no=1, started_at=now - timedelta(days=4),
                           deadline_at=now, answers={}, score=4, max_score=10, status="submitted", submitted_at=now))
    path = "/teacher/students/4/results"
    teacher = client.get(path, headers=auth(1)).json()
    assert teacher["average"] == 2 and teacher["needs_attention"]
    assert client.get(path, headers=auth(5)).status_code == 404
    profile = client.get(path, headers=auth(6)).json()
    assert profile["attempts"] == [] and not profile["needs_attention"]
    row = next(r for r in client.get("/teacher/students", headers=auth(6)).json() if r["id"] == 4)
    assert row["average_score"] is None and not row["score_warning"]


def test_online_and_posted_marks_trigger_one_warning_without_practice(score_form_assistants):
    client, factory = score_form_assistants
    now = center_local_now().replace(microsecond=0)
    with factory.begin() as db:
        first = db.get(Exam, 1)
        first.opens_at = now.replace(hour=0, minute=0, second=0)
        first.closes_at = now
        attempt = db.query(ExamAttempt).filter_by(exam_id=1, student_id=2, attempt_no=2).one()
        attempt.score, attempt.started_at, attempt.submitted_at = 12, now, now
        db.get(Exam, 2).kind = "practice"
        practice = db.query(ExamAttempt).filter_by(exam_id=2, student_id=2).one()
        practice.status, practice.submitted_at = "submitted", now
        practice.score, practice.max_score = 10, 10
        lesson = db.get(ClassSession, 1)
        lesson.starts_at, lesson.ends_at = now, now + timedelta(hours=1)
        db.add(ScoreForm(session_id=1, teacher_id=5, closed_at=now))
        db.flush()
        db.add(ScoreItem(id=1, session_id=1, title="KT"))
        db.flush()
        db.add(ScoreMark(student_id=2, item_id=1, score=6))
    for viewer in (1, 5):
        client.headers.update(auth(viewer))
        assert screens(client, 1, 2, now.strftime("%Y-%m")) == [6] * 5
        profile = client.get("/teacher/students/2/results").json()
        assert profile["counted"] == 2 and profile["needs_attention"]
        assert {row["exam_id"] for row in profile["attempts"]} == {-1, 1}
        alerts = client.get("/teacher/dashboard/attention").json()["students"]
        assert [s["id"] for s in alerts if s["score_warning"]] == [2]


def test_new_class_assistant_cannot_see_previous_class_scores(score_form_assistants):
    client, factory = score_form_assistants
    now = center_local_now()
    with factory.begin() as db:
        # Chi moved from 12A to 12B yesterday. Both scores are in the same school grade.
        db.get(Exam, 4).status = "cancelled"
        for sid, class_id, start, score in [(2, 1, now - timedelta(days=2), 4),
                                            (3, 2, now - timedelta(hours=2), 8)]:
            db.add(ClassSession(id=sid, class_id=class_id, teaching_week=1, topic="Test",
                                starts_at=start, ends_at=start + timedelta(hours=1)))
            db.flush()
            db.add(SessionAttendance(session_id=sid, student_id=4))
            db.add(ScoreForm(session_id=sid, teacher_id=1, closed_at=start + timedelta(hours=1)))
            db.flush()
            db.add(ScoreItem(id=sid, session_id=sid, title="KT"))
            db.flush()
            db.add(ScoreMark(item_id=sid, student_id=4, score=score))

    path = "/teacher/students/4/results"
    assert client.get(path, headers=auth(5)).status_code == 404
    assert client.get(path, headers=auth(1)).json()["average"] == 6
    profile = client.get(path, headers=auth(6)).json()
    assert profile["average"] == 8
    assert [row["class_id"] for row in profile["attempts"]] == [2]
    directory = client.get("/teacher/students", headers=auth(6)).json()
    assert next(s for s in directory if s["id"] == 4)["average_score"] == 8


def test_only_individual_homework_deadline_counts_for_missing_work(api):
    client, factory = api
    with factory.begin() as db:
        exam = db.get(Exam, 1)
        month = exam.opens_at.strftime("%Y-%m")
        exam.kind = "homework"
        db.get(ExamParticipant, (1, 3)).homework_due_at = exam.closes_at
        exam.closes_at += timedelta(days=3)
    assert screens(client, 1, 3, month) == [0, 0, 0, 0, 0]


def test_missed_exam_counts_as_zero_on_every_screen(api):
    client, factory = api
    with factory.begin() as db:
        month = db.get(Exam, 1).opens_at.strftime("%Y-%m")
    assert screens(client, 1, 3, month) == [0, 0, 0, 0, 0]
    results = client.get("/teacher/students/3/results").json()
    assert [(a["title"], a["status"], a["normalized"]) for a in results["attempts"]] == [("[TEST] Kỳ 1", "missing", 0)]
    assert results["counted"] == 1 and not results["needs_attention"]


def test_missed_exam_is_ignored_when_the_student_was_not_studying(api):
    client, factory = api
    with factory.begin() as db:
        opened = db.get(Exam, 1).opens_at
        month = opened.strftime("%Y-%m")
        # Bình nghỉ học trước giờ mở đề rồi quay lại sau đó.
        enrollment = db.query(ClassEnrollment).filter_by(student_id=3).one()
        enrollment.ends_at = opened - timedelta(hours=1)
        db.add(ClassEnrollment(student_id=3, class_id=1, starts_at=opened + timedelta(hours=1)))
    assert screens(client, 1, 3, month) == [None] * 5
    cells = next(s for s in client.get(URL).json()["students"] if s["id"] == 3)["cells"]
    assert cells[0] == {"exam_id": 1, "status": "missing", "score": None}


@pytest.fixture
def swapped_lesson(api):
    """An (lớp 12A) đổi ca tạm sang 12B, làm bài trên phiếu của 12B được 6 điểm."""
    client, factory = api
    start = center_local_now() - timedelta(hours=5)
    with factory.begin() as db:
        for sid in (1, 2):
            db.add(ClassSession(id=sid, class_id=sid, teaching_week=1, topic="Test", ends_at=start + timedelta(hours=sid + 1),
                                starts_at=start + timedelta(hours=sid)))
        db.flush()
        db.add(SessionsTransfer(student_id=2, original_session_id=1, replacement_sessions_id=2))
        db.add(SessionAttendance(session_id=2, student_id=2))
        db.add(ScoreForm(session_id=2, teacher_id=1, closed_at=center_local_now()))
        db.flush()
        db.add(ScoreItem(id=9, session_id=2, title="KT"))
        db.flush()
        db.add(ScoreMark(student_id=2, item_id=9, score=6))
    return client, factory, (start + timedelta(hours=1)).strftime("%Y-%m")


def test_swapped_score_visible_only_to_home_class_assistant(swapped_lesson):
    client, factory, _ = swapped_lesson
    with factory.begin() as db:
        assign_assistants(db, db.get(ClassSession, 1).starts_at)
        db.get(ScoreForm, 2).teacher_id = 6
    report = client.get("/teacher/reports/classes/1/sessions/1/grades", headers=auth(5)).json()
    assert report["cells"]["2"].count({"exam_id": -9, "status": "scored", "score": 6}) == 1
    profile = client.get("/teacher/students/2/results", headers=auth(5)).json()
    # One posted score, two attempts on exam 1 and one unfinished attempt on exam 2.
    assert sorted((a["exam_id"], a["class_id"]) for a in profile["attempts"]) == [
        (-9, 1), (1, 1), (1, 1), (2, 1),
    ]
    assert profile["average"] == 6.5 and profile["counted"] == 2
    with factory() as db:
        from app.modules.students.teacher.results.repository import StudentResultsRepository
        assert list(StudentResultsRepository(db).classroom_scores(6, 2)) == []


def test_score_of_a_swapped_lesson_belongs_to_the_home_class(swapped_lesson):
    client, _, month = swapped_lesson
    data = client.get(URL).json()
    assert [exam["title"] for exam in data["exams"]][-1] == "KT · [TEST] 12B"
    cells = {s["id"]: s["cells"][-1] for s in data["students"]}
    assert cells[2] == {"exam_id": -9, "status": "scored", "score": 6}
    assert cells[3]["status"] == "not_assigned"
    assert [exam["id"] for exam in client.get("/teacher/classes/2/grades").json()["exams"]] == [4]
    session = client.get("/teacher/reports/classes/1/sessions/1/grades").json()
    assert session["cells"]["2"][-1] == {"exam_id": -9, "status": "scored", "score": 6}
    assert screens(client, 1, 2, month)[:4] == [6.5] * 4


@pytest.mark.parametrize("attended", [True, False])
def test_report_counts_the_lesson_the_student_swapped_to(swapped_lesson, attended):
    client, factory, month = swapped_lesson
    if not attended:
        with factory.begin() as db:
            db.delete(db.get(SessionAttendance, (2, 2)))
    def counts(class_id):
        rows = client.get("/teacher/reports/classes", params={"month": month, "class_id": class_id}).json()
        return {s["id"]: (s["present"], s["absent"]) for s in rows["current"]["students"]}
    assert counts(1)[2] == ((1, 0) if attended else (0, 1))
    assert 2 not in counts(2)


def test_rename_and_remove_empty_score_column(score_form_assistants):
    # Lát 4.4: đổi tên cột và xóa cột trống không làm mất điểm.
    client, factory = score_form_assistants
    url = "/teacher/score-forms/1"
    with factory.begin() as db:
        db.add(SessionAbsence(session_id=1, student_id=3))
    assert client.post(url + "/items", json={"version": 0, "titles": ["A", "B", "C"]}).status_code == 204
    sheet = client.get(url).json()
    a, b, c = [item["id"] for item in sheet["items"]]
    ver = lambda: dict(version=client.get(url).json()["version"], first_item=a)
    assert client.put(f"{url}/items/{b}", json={**ver(), "title": " a "}).status_code == 409  # Trùng tên.
    assert client.put(f"{url}/items/{b}", json={"version": 0, "first_item": a, "title": "Bài 2"}).status_code == 409
    assert client.put(f"{url}/items/{b}", json={**ver(), "title": "Bài 2"}).status_code == 204
    assert client.put(f"{url}/items/{b}", headers=auth(2), json={**ver(), "title": "X"}).status_code == 403
    change = {"items": [a, b, c], "previous": [None, None, None], "scores": [8, 7, None]}
    assert client.put(url + "/students/2", json=change).status_code == 204
    assert client.request("DELETE", f"{url}/items/{b}", json=ver()).status_code == 409  # Đã có điểm.
    old = ver()
    assert client.request("DELETE", f"{url}/items/{c}", json=old).status_code == 204
    assert client.request("DELETE", f"{url}/items/{c}", json=old).status_code == 409  # Gửi lại: phiếu đã đổi.
    sheet = client.get(url).json()
    assert [i["title"] for i in sheet["items"]] == ["A", "Bài 2"]
    assert sheet["rows"][0]["scores"] == [8, 7]
    # Học sinh còn giữ danh sách bài cũ thì bị yêu cầu tải lại, không ghi nhầm cột.
    assert client.put("/student/score-forms/1", headers=auth(2), json=change).status_code == 409
    close = {"version": sheet["version"], "first_item": a, "present": [2]}
    assert client.post(url + "/close", headers=auth(5), json=close).status_code == 204
    closed = ver()
    assert client.request("DELETE", f"{url}/items/{b}", json=closed).status_code == 409
    assert client.put(f"{url}/items/{a}", json={**closed, "title": "Bài 1"}).status_code == 204
    with factory() as db:
        assert db.get(ScoreMark, (a, 2)).score == 8 and db.get(ScoreMark, (b, 2)).score == 7


def test_cover_assistant_cannot_rename_closed_form(score_form_assistants):
    client, factory = score_form_assistants
    url = "/teacher/score-forms/1"
    with factory.begin() as db:
        db.add(SessionAbsence(session_id=1, student_id=3))
        db.add(AssistantShift(session_id=1, assistant_id=6, kind="cover"))
    assert client.post(url + "/items", headers=auth(6), json={"version": 0, "titles": ["A", "B"]}).status_code == 204
    a, b = [item["id"] for item in client.get(url, headers=auth(6)).json()["items"]]
    assert client.put(f"{url}/items/{b}", headers=auth(6), json={"version": 1, "first_item": a, "title": "B2"}).status_code == 204
    assert client.request("DELETE", f"{url}/items/{a}", headers=auth(6), json={"version": 2, "first_item": a}).status_code == 204
    assert client.request("DELETE", f"{url}/items/{b}", headers=auth(6), json={"version": 3, "first_item": b}).status_code == 409
    close = {"version": 3, "first_item": b, "present": [2]}
    assert client.post(url + "/close", headers=auth(6), json=close).status_code == 204
    body = {"version": 4, "first_item": b, "title": "B3"}
    assert client.put(f"{url}/items/{b}", headers=auth(6), json=body).status_code == 403
    assert client.put(f"{url}/items/{b}", json=body).status_code == 204
