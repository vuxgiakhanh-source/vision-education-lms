from datetime import timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import sessionmaker

from app.core.config import settings
from app.core.enums.user_role import UserRole
from app.core.security import create_access_token
from app.database.database import get_session_factory
from app.main import app
from app.models.user import User

UPLOAD_URL = "/teacher/exams/imports/source-files"


def authorization(user_id: int) -> dict[str, str]:
    token = create_access_token({"id": user_id}, timedelta(minutes=5))
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture(name="upload_session_factory")
def upload_session_factory(sqlite_engine):
    factory = sessionmaker(bind=sqlite_engine)
    with factory.begin() as db:
        for user_id, role in ((1, UserRole.TEACHER), (2, UserRole.STUDENT), (3, UserRole.TEACHER)):
            db.add(User(
                id=user_id,
                phone_number=str(user_id),
                full_name=f"User {user_id}",
                hashed_password="unused",
                role=role,
                is_active=True,
                must_change_password=False,
            ))
    return factory


@pytest.fixture(name="upload_client")
def upload_client(monkeypatch, upload_session_factory, tmp_path):
    monkeypatch.setitem(app.dependency_overrides, get_session_factory, lambda: upload_session_factory)
    monkeypatch.setattr(settings, "exam_source_storage_root", tmp_path)
    with TestClient(app) as client:
        yield client
