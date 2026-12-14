from datetime import timedelta
from io import BytesIO

import pytest
from fastapi.testclient import TestClient
from openpyxl import load_workbook
from sqlalchemy import select
from sqlalchemy.orm import sessionmaker

from app.core.clock import center_local_now
from app.core.enums.user_role import UserRole
from app.core.security import create_access_token, verify_password
from app.database.database import get_session_factory
from app.main import app
from app.models.classroom import Class
from app.models.user import User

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


def upload(client, rows, fingerprint=None):
    book = load_workbook(BytesIO(client.get(URL + "/template").content))
    sheet = book.active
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
    assert client.get("/teacher/students").json() == []
    response = upload(client, rows, preview["fingerprint"])
    assert response.status_code == 200
    with factory() as db:
        user = db.scalar(select(User).where(User.phone_number == VALID[1]))
        assert user.must_change_password and verify_password(response.json()["passwords"][0], user.hashed_password)
    saved = {r["phone_number"]: r for r in client.get("/teacher/students").json()}
    assert saved[VALID[1]]["classroom"] == "12A"
    assert saved["0900000002"]["classroom"] is None
    assert saved["0900000002"]["parent_phone"] == "0900000003"
    assert upload(client, rows, preview["fingerprint"]).status_code == 409
    assert "đã có" in str(upload(client, rows).json()["rows"][0]["errors"])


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
