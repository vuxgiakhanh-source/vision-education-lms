from datetime import date, timedelta
from io import BytesIO

import pytest
from fastapi.testclient import TestClient
from openpyxl import load_workbook
from sqlalchemy import select
from sqlalchemy.orm import sessionmaker

from app.core.clock import center_local_now
from app.core.enums.user_role import UserRole
from app.core.security import create_access_token, hash_password, verify_password
from app.database.database import get_session_factory
from app.main import app
from app.models.classroom import Class, ClassEnrollment
from app.models.exam import Exam, ExamParticipant
from app.models.exam_attempt import ExamAttempt
from app.models.exam_paper import ExamPaper
from app.models.schedule import (
    ClassSession,
    SessionAbsence,
    SessionAttendance,
    SessionsTransfer,
)
from app.models.student import Student
from app.models.user import User
from app.modules.auth.session.repository import SessionRepository
from app.modules.auth.session.service import SessionService

URL = "/teacher/students/imports"
VALID = ["[TEST] Minh", "0912222333", None, "THPT A", 12, "12A"]


def auth(uid):
    return {"Authorization": "Bearer " + create_access_token({"id": uid}, timedelta(minutes=5))}


@pytest.fixture
def api(sqlite_engine, monkeypatch):
    factory = sessionmaker(bind=sqlite_engine)
    with factory.begin() as db:
        for uid, role in [(1, UserRole.TEACHER), (2, UserRole.STUDENT)]:
            db.add(User(id=uid, full_name="[TEST]", role=role, phone_number=str(uid),
                        hashed_password="unused", must_change_password=False))
        db.add(Class(id=1, name="12A", grade=12, default_capacity=1, starts_at=center_local_now()))
    monkeypatch.setitem(app.dependency_overrides, get_session_factory, lambda: factory)
    with TestClient(app, headers=auth(1)) as client:
        yield client, factory


def upload(client, rows, fingerprint=None, *, legacy=False):
    book = load_workbook(BytesIO(client.get(URL + "/template").content))
    sheet = book.active
    assert sheet["G1"].value == "Ngày sinh"
    assert sheet["G2"].number_format == "dd/mm/yyyy"
    if legacy:
        sheet.delete_cols(7)
    assert sheet["B2"].number_format == sheet["C2"].number_format == "@"
    assert len(sheet.data_validations.dataValidation) == 3
    assert book["Lop"]["C1"].value == "12A"
    assert book.defined_names["Khoi12"].attr_text == "'Lop'!$C$1:$C$1"
    assert sheet.data_validations.dataValidation[-1].formula1 == 'INDIRECT("Khoi"&$E2)'
    for i, row in enumerate(rows, 2):
        for j, value in enumerate(row, 1):
            sheet.cell(i, j, value)
    stream = BytesIO()
    book.save(stream)
    return client.post(URL, files={"file": ("test.xlsx", stream.getvalue())},
                       data={"fingerprint": fingerprint} if fingerprint else {})


def test_create_with_and_without_class(api):
    client, factory = api
    rows = [VALID, ["[TEST] Lan", "0900000002", "0900000003", "THPT B", 11, None]]
    preview = upload(client, rows).json()
    assert not any(r["errors"] for r in preview["rows"])
    assert preview["passwords"] is None
    assert client.get("/teacher/students").json() == []
    response = upload(client, rows, preview["fingerprint"])
    assert response.status_code == 200
    assert response.json()["passwords"] == ["1", "1"]
    with factory() as db:
        users = db.scalars(select(User).where(User.phone_number.in_([row[1] for row in rows]))).all()
        assert len(users) == 2
        assert all(user.must_change_password and verify_password("1", user.hashed_password) for user in users)
        assert users[0].hashed_password != users[1].hashed_password
    saved = {r["phone_number"]: r for r in client.get("/teacher/students").json()}
    assert saved[VALID[1]]["classroom"] == "12A"
    assert saved["0900000002"]["classroom"] is None
    assert saved["0900000002"]["parent_phone"] == "0900000003"
    assert upload(client, rows, preview["fingerprint"]).json() == response.json()
    assert upload(client, rows).json() == response.json()
    assert upload(client, rows, "another-fingerprint").status_code == 409
    edited = [["Minh đã sửa", *VALID[1:]], rows[1]]
    assert upload(client, edited, preview["fingerprint"]).status_code == 409
    with factory.begin() as db:
        db.add(User(id=100, full_name="Giáo viên khác", role=UserRole.TEACHER, phone_number="100",
                    hashed_password="unused", must_change_password=False))
    with TestClient(app, headers=auth(100)) as other_teacher:
        assert upload(other_teacher, rows, preview["fingerprint"]).status_code == 409
        assert upload(other_teacher, rows).json()["passwords"] is None
    assert len(client.get("/teacher/students").json()) == 2


def test_invalid_and_stale_file(api):
    client, factory = api
    assert client.get(URL + "/template", headers=auth(2)).status_code == 403
    assert client.post(URL, headers=auth(2), files={"file": ("a.xlsx", b"x")}).status_code == 403
    assert client.post(URL, files={"file": ("a.xlsx", b"x")}).status_code == 422
    assert upload(client, []).status_code == 422
    assert upload(client, [["=1+1"]]).status_code == 422
    rows = [VALID, VALID, ["A", "123", "123", "", 11, "12A"], ["B", "0900000004", "", "T", 10, "10X"]]
    preview = upload(client, rows).json()
    assert all(r["errors"] for r in preview["rows"])
    assert "trùng" in str(preview) and "còn 1 chỗ" in str(preview)
    assert upload(client, rows, preview["fingerprint"]).status_code == 409
    digest = upload(client, [VALID]).json()["fingerprint"]
    with factory.begin() as db:
        db.get(Class, 1).default_capacity = 0
    assert upload(client, [VALID], digest).status_code == 409
    assert client.get("/teacher/students").json() == []


def test_import_birth_dates_and_replay(api):
    client, _ = api
    rows = [VALID + [date(2012, 2, 29)], ["Lan", "0900000002", None, "THPT B", 11, None, "03/04/2010"]]
    preview = upload(client, rows).json()
    assert [r["date_of_birth"] for r in preview["rows"]] == ["2012-02-29", "2010-04-03"]
    key = preview["fingerprint"]
    assert upload(client, [VALID + ["01/01/2010"], rows[1]], key).status_code == 409
    assert client.get("/teacher/students").json() == []
    saved = upload(client, rows, key)
    assert saved.status_code == 200
    assert upload(client, rows, key).json() == saved.json()
    assert {r["phone_number"]: r["date_of_birth"] for r in client.get("/teacher/students").json()} == {
        VALID[1]: "2012-02-29", "0900000002": "2010-04-03",
    }


def test_excel_birth_date_accepts_unpadded_day_and_month(api):
    client, _ = api
    rows = [VALID + ["4/3/2010"]]
    preview = upload(client, rows).json()
    assert preview["rows"][0]["date_of_birth"] == "2010-03-04"
    for text in ("04/3/2010", "4/03/2010", "04/03/2010"):
        assert upload(client, [VALID + [text]]).json() == preview
    assert upload(client, rows, preview["fingerprint"]).status_code == 200
    assert client.get("/teacher/students").json()[0]["date_of_birth"] == "2010-03-04"


def test_old_template_and_empty_birthday_share_receipt(api):
    client, _ = api
    key = upload(client, [VALID], legacy=True).json()["fingerprint"]
    result = upload(client, [VALID], key, legacy=True)
    assert result.status_code == 200
    assert upload(client, [VALID], key).json() == result.json()
    assert client.get("/teacher/students").json()[0]["date_of_birth"] is None


def test_invalid_birth_dates_block_entire_import(api):
    client, _ = api
    rows = [VALID] + [["Lan", f"090012345{i}", None, "THPT B", 11, None, value]
                      for i, value in enumerate(["31/02/2010", "01/01/2999", "12/31/2010", "abc"])]
    preview = upload(client, rows).json()
    assert not preview["rows"][0]["errors"]
    assert all("Ngày sinh" in str(r["errors"]) for r in preview["rows"][1:])
    assert upload(client, rows, preview["fingerprint"]).status_code == 409
    assert not client.get("/teacher/students").json()


def test_manual_birth_date(api):
    client, _ = api
    body = dict(name="An", phone="0900000004", school="THPT A", grade=12)
    for invalid in ("2010-02-29", "2999-01-01", 0):
        assert client.post("/teacher/students", json={**body, "date_of_birth": invalid}).status_code == 422
    assert client.post("/teacher/students", json={**body, "date_of_birth": "2010-04-03"}).status_code == 201
    assert client.get("/teacher/students").json()[0]["date_of_birth"] == "2010-04-03"


def test_create_student_manually(api):
    client, factory = api
    url = "/teacher/students"
    request = {"name": "[TEST] An", "phone": "0900000004", "school": "THPT A",
               "grade": 12, "class_id": 1}

    assert client.post(url, json=request, headers=auth(2)).status_code == 403
    assert client.post(url, json={**request, "phone": "123"}).status_code == 422
    assert client.post(url, json={**request, "grade": 11}).status_code == 409
    assert client.get(url).json() == []

    created = client.post(url, json=request)
    assert created.status_code == 201
    with factory() as db:
        user = db.get(User, created.json()["id"])
        assert user.must_change_password and verify_password("1", user.hashed_password)
    duplicate = client.post(url, json=request)
    assert duplicate.status_code == 409
    assert duplicate.json()["detail"] == "Số điện thoại đã tồn tại"

    another = {**request, "phone": "0900000005"}
    assert client.post(url, json=another).status_code == 409
    assert client.post(url, json={**another, "class_id": None}).status_code == 201
    directory = {row["phone_number"]: row["classroom"] for row in client.get(url).json()}
    assert directory == {"0900000004": "12A", "0900000005": None}


def test_teacher_student_results(api):
    client, factory = api
    now = center_local_now()
    with factory.begin() as db:
        db.add(Student(user_id=2, grade=12))
        db.add(User(id=3, full_name="[TEST] Teacher B", role=UserRole.TEACHER, phone_number="0900000003",
                    hashed_password="unused", must_change_password=False))
        db.flush()
        db.add(ExamPaper(id=1, created_by=1, title='[TEST] Paper', kind='structured', structure={}, structure_hash='abc', created_at=now))
        db.flush()
        for i, points in enumerate([[18, 12], [0], [20, None], [20], [20], [None], [5]], 1):
            db.add(Exam(id=i, title=f'[TEST] Toán {i}', created_by=3 if i == 5 else 1,
                        status='cancelled' if i == 4 else 'published', paper_id=1, created_at=now,
                        opens_at=now-timedelta(days=3), closes_at=now+timedelta(days=1), duration_minutes=60))
            db.flush()
            db.add(ExamParticipant(exam_id=i, student_id=2, added_via='student'))
            for j, point in enumerate(points, 1):
                active = point is None and i == 3
                db.add(ExamAttempt(exam_id=i, student_id=2, attempt_no=j,
                                   started_at=now-timedelta(hours=5-j), deadline_at=now, answers={}, score=point,
                                   max_score=0 if i == 7 else 20, status='in_progress' if active else 'auto_submitted' if i == 2 else 'submitted',
                                   submitted_at=None if active else now))

    url = "/teacher/students/2/results"
    assert client.get(url, headers=auth(2)).status_code == 403
    assert client.get("/teacher/students/999/results").status_code == 404
    data = client.get(url).json()
    assert data["average"] == 3 and data["highest"] == 6 and data["counted"] == 2
    assert data["needs_attention"]
    assert {a["exam_id"] for a in data["attempts"]} == {1, 2, 3, 6, 7}
    assert len(data["attempts"]) == 7
    row = client.get("/teacher/students").json()[0]
    assert row["average_score"] == 3 and row["needs_attention"]
    with factory.begin() as db:
        db.add(User(id=4, full_name="[TEST] Lan", role=UserRole.STUDENT, phone_number="0900000004",
                    hashed_password="unused"))
        db.flush()
        db.add(Student(user_id=4, grade=12))
    empty = client.get("/teacher/students/4/results").json()
    assert empty["average"] is None and empty["attempts"] == [] and not empty["needs_attention"]
    directory = {row["id"]: row for row in client.get("/teacher/students").json()}
    assert directory[4]["attendance"] is None and not directory[4]["needs_attention"]
    assert directory[2]["score_warning"] and directory[2]["needs_attention"]
    attention = "/teacher/dashboard/attention"
    assert client.get(attention, headers=auth(2)).status_code == 403
    response = client.get(attention)
    assert response.headers["cache-control"] == "no-store"
    assert response.json()["total"] == 1
    item = response.json()["students"][0]
    assert item["id"] == 2 and item["score_warning"] and not item["absence_warning"]
    assert not {"phone_number", "parent_phone", "date_of_birth"}.intersection(item)
    with factory.begin() as db:
        for sid in range(1, 5):
            start = now - timedelta(days=6-sid)
            db.add(ClassSession(id=sid, class_id=1, teaching_week=sid, topic="[TEST] Toán",
                                starts_at=start, ends_at=start + timedelta(hours=1),
                                attendance_closed_at=start + timedelta(hours=1)))
            db.flush()
            db.add(SessionAbsence(session_id=sid, student_id=2, pending=sid == 4))
    rows = client.get("/teacher/students").json()
    assert sum(row["needs_attention"] for row in rows) == 1
    both = next(row for row in rows if row["id"] == 2)
    assert both["attendance"]["percent"] == 0 and both["attendance"]["recent_total"] == 3
    assert both["attendance"]["absence_warning"] and both["score_warning"]
    current = client.get(attention).json()["students"][0]
    assert current["absence_warning"] and current["score_warning"] and not current["reminded"]
    reminder = attention + "/2/reminder"
    assert client.put(reminder, json={"version": item["version"]}).status_code == 409
    payload = {"version": current["version"]}
    assert client.put(reminder, headers=auth(2), json=payload).status_code == 403
    for _ in range(2):
        assert client.put(reminder, json=payload).status_code == 204
    assert client.get(attention).json()["students"][0]["reminded"]
    notices = client.get("/notifications", headers=auth(2)).json()["items"]
    assert sorted(n["topic"] for n in notices if n["topic"].endswith("_reminder")) == ["attendance_reminder", "score_reminder"]
    assert not client.get("/notifications", headers=auth(3)).json()["items"]
    assert client.get(url, headers=auth(3)).json()["average"] == 10
    with factory.begin() as db:
        db.scalar(select(ExamAttempt).where(ExamAttempt.exam_id == 2)).score = 8
    updated = client.get(url).json()
    assert updated["average"] == 5 and updated["needs_attention"]
    with factory.begin() as db:
        db.scalar(select(ExamAttempt).where(ExamAttempt.exam_id == 2)).score = 14
    assert not client.get(url).json()["needs_attention"]
    row = next(row for row in client.get("/teacher/students").json() if row["id"] == 2)
    assert not row["score_warning"] and row["needs_attention"]
    assert not client.get(attention).json()["students"][0]["score_warning"]
    with factory.begin() as db:
        db.delete(db.get(SessionAbsence, (1, 2)))
        db.add(SessionAttendance(session_id=1, student_id=2))
    row = next(row for row in client.get("/teacher/students").json() if row["id"] == 2)
    assert row["attendance"]["percent"] == 33 and row["needs_attention"]
    with factory.begin() as db:
        db.delete(db.get(SessionAbsence, (2, 2)))
        db.add(SessionAttendance(session_id=2, student_id=2))
    assert client.get(attention).json() == {"total": 0, "students": []}


def test_teacher_placement_withdrawal_and_resume(api):
    client, factory = api
    url = "/teacher/students/2/enrollment"
    with factory.begin() as db:
        db.add(Student(user_id=2, grade=12))
        db.add(Class(id=3, name="[TEST] 11A", grade=11, starts_at=center_local_now()))
    assert client.get(url, headers=auth(2)).status_code == 403
    assert client.get("/teacher/students/1/enrollment").status_code == 404
    options = client.get(url).json()
    assert options["permanent"]["current_class"] is None
    assert [c["class_id"] for c in options["permanent"]["options"]] == [1]
    assign = dict(action="assign", version=0, enrollment_id=None, class_id=1)
    assert client.post(url, headers=auth(2), json=assign).status_code == 403
    assert client.post(url, json=dict(assign, class_id=3)).status_code == 409
    assert client.post(url, json=assign).status_code == 204
    assert client.post(url, json=assign).status_code == 409
    current = client.get(url).json()
    enrollment = current["permanent"]["current_enrollment_id"]
    withdraw = dict(action="withdraw", version=1, enrollment_id=enrollment)
    assert client.post(url, json=dict(withdraw, enrollment_id=None)).status_code == 409
    assert client.post(url, json=withdraw).status_code == 204
    assert client.get("/teacher/students").json()[0]["withdrawn_at"]
    assert client.post(url, json=dict(assign, version=2)).status_code == 409
    assert client.post(url, json=dict(action="resume", version=2, enrollment_id=None)).status_code == 204
    assert client.post(url, json=assign).status_code == 409
    assert client.post(url, json=dict(assign, version=3)).status_code == 204
    with factory() as db:
        assert db.get(User, 2).is_active
        assert db.get(Student, 2).withdrawn_at is None
        assert db.get(ClassEnrollment, enrollment).ends_at is not None
        assert len(db.scalars(select(ClassEnrollment)).all()) == 2


def test_profile_persists_without_changing_login_or_class(api, monkeypatch):
    from app.core import changes

    signals = []
    journals = []
    monkeypatch.setattr(changes, "publish", lambda topics:
                        (journals if "admin_journal" in topics else signals).append(topics))
    client, factory = api
    with factory.begin() as db:
        db.add(Student(user_id=2, grade=12))
    url = "/teacher/students/2/profile"
    initial = client.get(url).json()
    assert initial["profile_version"] == 0
    assert client.get(url, headers=auth(2)).status_code == 403
    assert client.put(url, headers=auth(2), json=initial).status_code == 403
    assert client.get("/teacher/students/1/profile").status_code == 404
    assert client.put("/teacher/students/999/profile", json=initial).status_code == 404
    edited = dict(initial, full_name=" [TEST] An ", school_name=" THPT A ", date_of_birth="2008-02-29",
                  parent_phone="0900000010", teacher_note="  Dòng một\nDòng hai  ")
    journals.clear()  # Ignore audit events from the preceding rejected requests.
    saved = client.put(url, json=edited)
    assert saved.status_code == 200
    assert journals == [("admin_journal",)]
    assert signals == [("directory", "roster", "profile-2")]
    current = client.get(url).json()
    assert saved.json() == current == dict(edited, full_name="[TEST] An", school_name="THPT A",
                                          teacher_note="Dòng một\nDòng hai", profile_version=1)
    assert client.put(url, json=dict(edited, full_name="[TEST] Cũ")).status_code == 409
    assert len(signals) == 1
    assert client.get(url).json() == current
    row, = client.get("/teacher/students").json()
    assert row["full_name"] == "[TEST] An" and row["parent_phone"] == "0900000010"
    assert row["grade"] == 12 and row["phone_number"] == "2" and "teacher_note" not in row
    assert client.put(url, json=current).json() == current
    cleared = dict(current, date_of_birth=None, parent_phone=None, teacher_note=None)
    assert client.put(url, json=cleared).status_code == 200
    assert signals[-1] == ("directory",)
    assert client.get(url).json() == dict(cleared, profile_version=2)


def test_invalid_profile_never_partially_updates(api):
    client, factory = api
    with factory.begin() as db:
        db.add(Student(user_id=2, grade=11, school_name="THPT A"))
    url = "/teacher/students/2/profile"
    initial = client.get(url).json()
    for changes in ({"full_name": "  "}, {"school_name": None}, {"parent_phone": "123"},
                    {"date_of_birth": "2099-01-01"}, {"date_of_birth": "2009-02-29"},
                    {"teacher_note": "x" * 2001}, {"grade": 10}, {"phone_number": "0900000001"}):
        body = {**initial, "full_name": "[TEST] Sửa", **changes}
        assert client.put(url, json=body).status_code == 422
    assert client.get(url).json() == initial


def test_teacher_manages_student_login_and_invalidates_old_sessions(api, monkeypatch):
    from app.core import changes

    signals = []
    journals = []
    monkeypatch.setattr(changes, "publish", lambda topics:
                        (journals if "admin_journal" in topics else signals).append(topics))
    client, factory = api
    account_url = "/teacher/students/2/account"
    with factory.begin() as db:
        db.get(User, 2).phone_number = "0900000002"
        db.get(User, 2).hashed_password = hash_password("PreviousPassword")
        db.add(Student(user_id=2, grade=12))
    with factory() as db:
        session = SessionService(SessionRepository(db)).start(2, UserRole.STUDENT, 0)

    assert client.get(account_url, headers=auth(2)).status_code == 403
    assert client.post("/teacher/students/1/account/reset-password").status_code == 404
    account = client.get(account_url)
    assert account.headers["cache-control"] == "no-store"
    assert account.json()["is_active"] is True
    journals.clear()
    assert client.post(account_url + "/reset-password").json()["must_change_password"] is True
    assert journals == [("admin_journal",)]
    assert signals[-1] == ("account", "account-2")
    assert client.put("/change-password", headers=auth(2), json={"new_password": "OtherPassword"}).status_code == 401
    client.cookies.set("lms_refresh", session.raw_token)
    assert client.post("/auth/refresh").status_code == 401

    def login(phone):
        return client.post("/login", json={"phone_number": phone, "password": "1", "remember": False})

    initial = login("0900000002")
    assert initial.status_code == 200 and initial.json()["must_change_password"] is True
    old_access = {"Authorization": "Bearer " + initial.json()["access_token"]}
    assert client.put(account_url + "/phone", json={"phone_number": "0900000003"}).json()["phone_number"] == "0900000003"
    assert signals[-1] == ("account", "account-2", "directory")
    assert client.put(account_url + "/phone", json={
        "phone_number": "0900000004", "expected_phone": "0900000002",
    }).status_code == 409
    assert client.get(account_url).json()["phone_number"] == "0900000003"
    assert login("0900000002").status_code == 401
    assert client.get("/me", headers=old_access).status_code == 401
    changed = login("0900000003")
    assert changed.status_code == 200
    changed_access = {"Authorization": "Bearer " + changed.json()["access_token"]}
    assert client.put(account_url + "/active", json={"is_active": False}).json()["is_active"] is False
    assert client.get("/me", headers=changed_access).json()["detail"]["code"] == "ACCOUNT_LOCKED"
    assert client.put(account_url + "/active", json={"is_active": True}).json()["is_active"] is True
    assert client.get("/me", headers=changed_access).status_code == 401
    assert login("0900000003").status_code == 200


def test_student_history_counts_makeup_once_and_shows_moves(api):
    client, factory = api
    now = center_local_now()
    switched_at = now - timedelta(days=9)
    with factory.begin() as db:
        db.get(Class, 1).starts_at = now - timedelta(days=40)
        db.add(Class(id=2, name="12B", grade=12, starts_at=now - timedelta(days=40)))
        db.add(Student(user_id=2, grade=12))
        db.flush()
        db.add_all([
            ClassEnrollment(student_id=2, class_id=1, starts_at=now - timedelta(days=40), ends_at=switched_at),
            ClassEnrollment(student_id=2, class_id=2, starts_at=switched_at),
        ])
        for sid, group, week, days in [(11, 1, 1, 22), (12, 2, 1, 21), (13, 1, 2, 15), (14, 2, 3, 8), (15, 2, 4, 1)]:
            starts = now - timedelta(days=days)
            db.add(ClassSession(id=sid, class_id=group, teaching_week=week, topic="[TEST] Toán", starts_at=starts,
                                ends_at=starts + timedelta(hours=1), attendance_closed_at=starts + timedelta(hours=1)))
        db.flush()
        db.add(SessionAttendance(session_id=12, student_id=2))
        db.add_all(SessionAbsence(session_id=sid, student_id=2) for sid in [11, 13, 14, 15])
        db.add(SessionsTransfer(student_id=2, original_session_id=11, replacement_sessions_id=12))

    url = "/teacher/students/2/attendance"
    assert client.get(url, headers=auth(2)).status_code == 403
    assert client.get("/teacher/students/8/attendance").status_code == 404
    response = client.get(url)
    assert response.status_code == 200, response.text
    assert response.headers["cache-control"] == "no-store"
    history = response.json()
    assert (history["present"], history["absent"], history["percent"]) == (1, 3, 25)
    assert history["absence_warning"] and history["recent_total"] == 4
    summary = client.get("/teacher/students").json()[0]
    assert summary["attendance"] == {k: v for k, v in history.items() if k not in ("sessions", "moves")}
    assert summary["needs_attention"] and not summary["score_warning"]
    assert [row["session_id"] for row in history["sessions"]] == [15, 14, 13, 12, 11]
    assert [move["kind"] for move in history["moves"]] == ["permanent", "temporary"]


def test_two_consecutive_results_and_recurrence():
    from decimal import Decimal

    from app.modules.students.teacher.attention import active_episode
    from app.modules.students.teacher.results.service import score_episode

    assert active_episode(enumerate([False, True, False])) is None
    assert active_episode(enumerate([False, False, True, False, True])) == "1"
    assert active_episode(enumerate([False, False, True, True])) is None
    assert active_episode(enumerate([False, False, True, True, False, False])) == "5"
    events = [(i, i, Decimal(score)) for i, score in enumerate([6, 5, 7, 7])]
    assert score_episode(reversed(events[:3])) == "1"
    assert score_episode(reversed(events)) is None
