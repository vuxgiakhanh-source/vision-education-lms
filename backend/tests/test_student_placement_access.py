"""R03/R04: staff enrollment and student creation use the main class assignment."""

import os
from datetime import timedelta
from io import BytesIO
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from openpyxl import load_workbook
from sqlalchemy import delete, event, select
from sqlalchemy.orm import sessionmaker

from app.core.clock import center_local_now
from app.core.enums.user_role import UserRole
from app.core.security import create_access_token
from app.database.database import engine, get_session_factory
from app.main import app
from app.models.assistant_shift import AssistantShift
from app.models.classroom import Class, ClassEnrollment
from app.models.notification import Notification
from app.models.schedule import ClassSession, SessionsTransfer
from app.models.student import Student, StudentImportReceipt
from app.models.user import User

STUDENTS = "/teacher/students"
ENROLLMENT = STUDENTS + "/2/enrollment"
IMPORTS = STUDENTS + "/imports"
TEACHER, PUPIL, MAIN, OTHER = 1, 2, 3, 4


def auth(uid):
    return {"Authorization": "Bearer " + create_access_token({"id": uid}, timedelta(minutes=5))}


@pytest.fixture
def school(sqlite_engine, monkeypatch):
    factory = sessionmaker(bind=sqlite_engine)
    now = center_local_now().replace(microsecond=0)
    with factory.begin() as db:
        for uid, role in [(TEACHER, UserRole.TEACHER), (PUPIL, UserRole.STUDENT),
                          (MAIN, UserRole.TEACHING_ASSISTANT), (OTHER, UserRole.TEACHING_ASSISTANT)]:
            db.add(User(id=uid, full_name="[TEST]", role=role, phone_number=str(uid),
                        hashed_password="unused", must_change_password=False))
        db.flush()
        db.add(Student(user_id=PUPIL, grade=12))
        for cid, name, assistant in [(1, "12A", MAIN), (2, "12B", MAIN), (3, "12C", OTHER)]:
            db.add(Class(id=cid, name=name, assistant_id=assistant, grade=12, default_capacity=10,
                         starts_at=now - timedelta(days=3)))
            db.flush()
            start = now + timedelta(days=cid)
            db.add(ClassSession(id=100 + cid, class_id=cid, teaching_week=1, topic="Test",
                                starts_at=start, ends_at=start + timedelta(hours=1)))
    monkeypatch.setitem(app.dependency_overrides, get_session_factory, lambda: factory)
    with TestClient(app, headers=auth(MAIN)) as client:
        yield client, factory


@pytest.fixture
def enrolled(school):
    client, factory = school
    with factory.begin() as db:
        db.add(ClassEnrollment(id=10, student_id=PUPIL, class_id=1,
                               starts_at=center_local_now() - timedelta(days=1)))
    return client, factory


def snapshot(factory):
    with factory() as db:
        return {
            "accounts": db.scalars(select(User.id).order_by(User.id)).all(),
            **{model.__tablename__: db.execute(select(model.__table__).order_by(*model.__table__.primary_key)).all()
               for model in (Student, ClassEnrollment, SessionsTransfer, Notification, StudentImportReceipt)},
        }


def assert_refused(response, expected, factory, before):
    after = snapshot(factory)
    changed = [key for key in before if before[key] != after[key]]
    assert (response.status_code, changed) == (expected, [])


@pytest.mark.parametrize("cover", [False, True])
def test_other_assistant_cannot_read_enrollment(enrolled, cover):
    client, factory = enrolled
    if cover:
        with factory.begin() as db:
            db.add(AssistantShift(session_id=101, assistant_id=OTHER, kind="cover"))
    response = client.get(ENROLLMENT, headers=auth(OTHER))
    assert response.status_code == 404


@pytest.mark.parametrize("kind", ["permanent", "temporary"])
def test_options_only_include_managed_classes(enrolled, kind):
    client, _ = enrolled
    data = client.get(ENROLLMENT).json()
    if kind == "permanent":
        assert {row["class_id"] for row in data["permanent"]["options"]} == {2}
        return
    assert {row["session_id"] for row in data["temporary"]["options"]} == {102}
    assert "12C" not in data["session_classes"].values()


@pytest.mark.parametrize("actor,action,status", [
    (OTHER, "withdraw", 403), (MAIN, "withdraw", 403), (OTHER, "leave", 404),
])
def test_rejected_change_preserves_history_and_transfers(enrolled, actor, action, status):
    client, factory = enrolled
    with factory.begin() as db:
        db.add(SessionsTransfer(student_id=PUPIL, original_session_id=101, replacement_sessions_id=102))
    before = snapshot(factory)
    response = client.post(ENROLLMENT, headers=auth(actor), json=dict(action=action, version=0, enrollment_id=10))
    assert_refused(response, status, factory, before)


def test_main_assistant_can_release_from_class(enrolled):
    client, factory = enrolled
    assert client.post(ENROLLMENT, json=dict(action="leave", version=0, enrollment_id=10)).status_code == 204
    with factory() as db:
        assert db.get(Student, PUPIL).withdrawn_at is None
        assert db.get(ClassEnrollment, 10).ends_at is not None


@pytest.mark.parametrize("actor", [TEACHER, MAIN])
@pytest.mark.parametrize("action", ["resume", "correct_grade", "withdraw"])
def test_unplaced_student_global_changes_are_teacher_only(school, action, actor):
    client, factory = school
    if action == "resume":
        with factory.begin() as db:
            db.get(Student, PUPIL).withdrawn_at = center_local_now()
    data = dict(action=action, version=0, enrollment_id=None)
    if action == "correct_grade":
        data["grade"] = 11
    before = snapshot(factory)
    response = client.post(ENROLLMENT, headers=auth(actor), json=data)
    if actor == TEACHER:
        assert response.status_code == 204
    else:
        assert_refused(response, 403, factory, before)


@pytest.mark.parametrize("via", ["enrollment", "roster"])
@pytest.mark.parametrize("target", [1, 3])
def test_placement_checks_destination(school, via, target):
    client, factory = school
    before = snapshot(factory)
    if via == "roster":
        batch = {"students": [{"student_id": PUPIL, "version": 0}]}
        response = client.post(f"/teacher/classes/{target}/students", json=batch)
    else:
        response = client.post(ENROLLMENT, json=dict(action="assign", version=0, enrollment_id=None, class_id=target))
    if target == 3:
        assert_refused(response, 404, factory, before)
    else:
        assert response.status_code == 204
        with factory() as db:
            assert db.scalar(select(ClassEnrollment.class_id)) == target


@pytest.mark.parametrize("kind", ["permanent", "temporary"])
@pytest.mark.parametrize("actor,target", [(MAIN, 2), (MAIN, 3), (OTHER, 3)])
def test_transfer_requires_both_classes(enrolled, kind, actor, target):
    client, factory = enrolled
    before = snapshot(factory)
    with factory() as db:
        lesson = db.get(ClassSession, 100 + target)
        start, end = lesson.starts_at.isoformat(), lesson.ends_at.isoformat()
    if kind == "permanent":
        first = dict(session_id=100 + target, teaching_week=1, starts_at=start, ends_at=end)
        response = client.post(ENROLLMENT + "/permanent", headers=auth(actor), json=dict(
            target_class_id=target, expected_current_enrollment_id=10, expected_first_session=first))
    else:
        response = client.put(ENROLLMENT + "/temporary/101", headers=auth(actor), json=dict(
            expected_enrollment_id=10, expected_current_session_id=101, target_session_id=100 + target,
            expected_target_starts_at=start, expected_target_ends_at=end))
    if target == 3:
        assert_refused(response, 404, factory, before)
    else:
        assert response.status_code == 200
        with factory() as db:
            if kind == "permanent":
                current = select(ClassEnrollment.class_id).where(ClassEnrollment.ends_at.is_(None))
                assert db.scalars(current).all() == [target]
            else:
                assert db.get(SessionsTransfer, (PUPIL, 101)).replacement_sessions_id == 100 + target


@pytest.mark.parametrize("actor,status", [(MAIN, 404), (TEACHER, 200)])
def test_temporary_transfer_checks_actual_class_too(enrolled, actor, status):
    client, factory = enrolled
    with factory.begin() as db:
        db.add(SessionsTransfer(student_id=PUPIL, original_session_id=101, replacement_sessions_id=103))
        target = db.get(ClassSession, 102)
        start, end = target.starts_at.isoformat(), target.ends_at.isoformat()
    before = snapshot(factory)
    response = client.put(ENROLLMENT + "/temporary/101", headers=auth(actor), json=dict(
        expected_enrollment_id=10, expected_current_session_id=103, target_session_id=102,
        expected_target_starts_at=start, expected_target_ends_at=end))
    if actor == TEACHER:
        assert response.status_code == status
    else:
        assert_refused(response, status, factory, before)


def test_reassignment_refreshes_open_class_forms(school, monkeypatch):
    from app.core import changes

    client, _ = school
    published = []
    monkeypatch.setattr(changes, "publish", published.append)
    response = client.put("/teacher/schedule/shifts/assignment/1", headers=auth(TEACHER),
                          json=dict(previous_id=MAIN, assistant_id=OTHER))
    assert response.status_code == 204
    assert any("classes" in topics for topics in published)
    assert not any(f"personal-{TEACHER}" in topics for topics in published)


def test_form_actions_and_required_class_follow_assignment(enrolled):
    client, factory = enrolled
    assert set(client.get(ENROLLMENT).json()["actions"]) == {"permanent", "temporary", "leave"}
    assert "withdraw" in client.get(ENROLLMENT, headers=auth(TEACHER)).json()["actions"]
    assert client.get(STUDENTS + "/create-options").json()["class_required"]
    assert not client.get(STUDENTS + "/create-options", headers=auth(TEACHER)).json()["class_required"]
    with factory.begin() as db:
        db.get(Class, 2).assistant_id = OTHER
    assert client.get(ENROLLMENT).json()["actions"] == ["leave"]
    with factory.begin() as db:
        db.get(Class, 1).assistant_id = OTHER
    before = snapshot(factory)
    response = client.post(ENROLLMENT, json=dict(action="leave", version=0, enrollment_id=10))
    assert_refused(response, 404, factory, before)


def test_create_options_only_show_managed_classes(school):
    client, _ = school
    options = client.get(STUDENTS + "/create-options").json()
    assert {row["id"] for row in options["classes"]} == {1, 2}


@pytest.mark.parametrize("actor,target,status", [(MAIN, 1, 201), (MAIN, 3, 404), (MAIN, None, 403), (TEACHER, None, 201)])
def test_create_student_scope(school, actor, target, status):
    client, factory = school
    before = snapshot(factory)
    response = client.post(STUDENTS, headers=auth(actor), json=dict(
        name="Test An", phone="0900000004", school="THPT A", grade=12, class_id=target,
        date_of_birth="2010-04-03"))
    if status != 201:
        assert_refused(response, status, factory, before)
    else:
        assert response.status_code == 201
        with factory() as db:
            uid = response.json()["id"]
            assert db.get(Student, uid).date_of_birth.isoformat() == "2010-04-03"
            assert db.scalar(select(ClassEnrollment.class_id).where(ClassEnrollment.student_id == uid)) == target


def test_template_only_lists_managed_classes(school):
    client, _ = school
    book = load_workbook(BytesIO(client.get(IMPORTS + "/template").content))
    assert {cell.value for cell in book["Lop"]["C"] if cell.value} == {"12A", "12B"}


def workbook(client, classes):
    book = load_workbook(BytesIO(client.get(IMPORTS + "/template").content))
    for i, name in enumerate(classes, 2):
        for col, value in enumerate(["Test An", f"09000000{i:02}", None, "THPT A", 12, name], 1):
            book.active.cell(i, col, value)
    stream = BytesIO()
    book.save(stream)
    return stream.getvalue()


def upload(client, content, fingerprint=None):
    return client.post(IMPORTS, files={"file": ("test.xlsx", content)},
                       data={"fingerprint": fingerprint} if fingerprint else {})


@pytest.mark.parametrize("stage", ["preview", "confirm"])
@pytest.mark.parametrize("invalid", ["12C", None])
def test_mixed_import_is_atomic(school, invalid, stage):
    client, factory = school
    content = workbook(client, ["12A", invalid])
    before = snapshot(factory)
    preview = upload(client, content).json()
    assert preview["passwords"] is None
    if stage == "preview":
        assert snapshot(factory) == before
        assert not preview["rows"][0]["errors"] and preview["rows"][1]["errors"]
    else:
        response = upload(client, content, preview["fingerprint"])
        assert_refused(response, 409, factory, before)


@pytest.mark.parametrize("stage", ["confirm", "replay", "preview_again"])
def test_import_rechecks_assignment_on_confirm_and_replay(school, stage):
    client, factory = school
    content = workbook(client, ["12A", "12B"])
    preview = upload(client, content).json()
    assert not any(row["errors"] for row in preview["rows"])
    if stage != "confirm":
        saved = upload(client, content, preview["fingerprint"])
        assert saved.status_code == 200 and len(saved.json()["passwords"]) == 2
        assert upload(client, content, preview["fingerprint"]).json() == saved.json()
    with factory.begin() as db:
        db.get(Class, 2).assistant_id = OTHER
    before = snapshot(factory)
    if stage == "preview_again":
        response = upload(client, content)
        assert snapshot(factory) == before
        assert response.status_code in (200, 403, 404, 409)
        assert not response.json().get("passwords")
        if response.status_code == 200:
            assert response.json()["rows"][1]["errors"]
        return
    response = upload(client, content, preview["fingerprint"])
    assert_refused(response, 409, factory, before)
    assert not response.json().get("passwords")


@pytest.mark.skipif(os.getenv("SCHEDULE_MYSQL_TESTS") != "1", reason="requires migrated local MySQL")
def test_import_sees_last_seat_taken_while_waiting_for_class(monkeypatch):
    assert engine.dialect.name == "mysql" and "test" in engine.url.database.lower()
    factory = sessionmaker(bind=engine)
    monkeypatch.setitem(app.dependency_overrides, get_session_factory, lambda: factory)
    key = uuid4().hex
    phone = f"09{uuid4().int % 10**8:08d}"
    with factory.begin() as db:
        staff = User(full_name=key, phone_number=key, hashed_password="unused",
                     role=UserRole.TEACHING_ASSISTANT, must_change_password=False)
        pupil = User(full_name=key, phone_number=uuid4().hex, hashed_password="unused", role=UserRole.STUDENT)
        db.add_all([staff, pupil])
        db.flush()
        group = Class(name=key, grade=12, default_capacity=1, assistant_id=staff.id,
                      starts_at=center_local_now() - timedelta(days=1))
        db.add_all([group, Student(user_id=pupil.id, grade=12)])
        db.flush()
        assistant, uid, cid = staff.id, pupil.id, group.id

    try:
        with TestClient(app, headers=auth(assistant)) as client:
            book = load_workbook(BytesIO(workbook(client, [key])))
            book.active["B2"] = phone
            stream = BytesIO()
            book.save(stream)
            content = stream.getvalue()
            preview = upload(client, content).json()
            assert not preview["rows"][0]["errors"]
            # Release the competing transaction just before the importer obtains
            # its class lock. A snapshot taken earlier would still see an empty class.
            with factory() as other:
                other.get(Class, cid, with_for_update=True)
                other.add(ClassEnrollment(student_id=uid, class_id=cid,
                                          starts_at=center_local_now() - timedelta(minutes=1)))
                other.flush()
                released = False

                def release_seat(conn, cursor, statement, parameters, context, executemany):
                    nonlocal released
                    if not released and "FROM classes" in statement and "FOR UPDATE" in statement:
                        released = True
                        other.commit()

                event.listen(engine, "before_cursor_execute", release_seat)
                try:
                    result = upload(client, content, preview["fingerprint"])
                finally:
                    event.remove(engine, "before_cursor_execute", release_seat)
                assert released and result.status_code == 409
                assert other.scalars(select(ClassEnrollment.student_id).where(ClassEnrollment.class_id == cid)).all() == [uid]
                assert other.scalar(select(StudentImportReceipt).where(StudentImportReceipt.teacher_id == assistant)) is None
    finally:
        with factory.begin() as db:
            members = db.scalars(select(ClassEnrollment.student_id).where(ClassEnrollment.class_id == cid)).all()
            db.execute(delete(StudentImportReceipt).where(StudentImportReceipt.teacher_id == assistant))
            db.execute(delete(ClassEnrollment).where(ClassEnrollment.class_id == cid))
            db.execute(delete(Class).where(Class.id == cid))
            db.execute(delete(Student).where(Student.user_id.in_([uid, *members])))
            db.execute(delete(User).where(User.id.in_([assistant, uid, *members])))
