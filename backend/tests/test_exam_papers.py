"""Lưu đề và khóa đáp án qua HTTP (SQLite), kèm ca gửi lại đồng thời trên MySQL."""

import os
import threading
import uuid
from datetime import datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, delete, func, select
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import settings
from app.core.enums.user_role import UserRole
from app.core.security import create_access_token
from app.database.database import get_session_factory
from app.main import app
from app.models.exam_paper import ExamAnswerKey, ExamPaper
from app.models.exam_source import ExamSourceFile
from app.models.user import User


def authorization(user_id: int = 1) -> dict[str, str]:
    return {"Authorization": f"Bearer {create_access_token({'id': user_id}, timedelta(minutes=5))}"}


@pytest.fixture
def paper_api(monkeypatch, sqlite_engine):
    session_factory = sessionmaker(bind=sqlite_engine)
    with session_factory.begin() as db:
        for user_id, role in ((1, UserRole.TEACHER), (2, UserRole.TEACHER), (3, UserRole.STUDENT)):
            db.add(User(id=user_id, full_name=f"User {user_id}", phone_number=str(user_id), hashed_password="x",
                        role=role, is_active=True, must_change_password=False))
        db.flush()
        for source_id, owner, kind in ((51, 1, "pdf"), (52, 2, "pdf"), (53, 1, "docx")):
            db.add(ExamSourceFile(id=source_id, owner_id=owner, kind=kind, original_name="de", sha256=str(source_id) * 32,
                                  size_bytes=1, storage_path="x", created_at=datetime(2026, 11, 26)))
    monkeypatch.setitem(app.dependency_overrides, get_session_factory, lambda: session_factory)
    with TestClient(app) as client:
        yield client, session_factory


def pdf_paper(**overrides):
    body = {
        "client_key": str(uuid.uuid4()),
        "title": "Đề ôn mặt cầu",
        "source_file_id": 51,
        "sections": [
            {"title": "PHẦN I", "questions": [
                {"number": 1, "type": "multiple_choice", "page": 1, "top": 120.5, "answer": "B"},
                {"number": 2, "type": "multiple_choice", "page": 1, "answer": None},
            ]},
            {"title": "PHẦN II", "questions": [
                {"number": 1, "type": "true_false", "answer": {"a": True, "b": False, "c": True, "d": False}},
            ]},
            {"title": "PHẦN III", "questions": [{"number": 1, "type": "short_answer", "answer": "3,5"}]},
        ],
    }
    body.update(overrides)
    return body


def test_create_paper_saves_structure_and_key_separately_and_reports_missing(paper_api):
    client, session_factory = paper_api
    response = client.post("/teacher/exams/papers", headers=authorization(), json=pdf_paper())
    assert response.status_code == 201
    assert response.json()["missing"] == ["1.2"]
    paper_id = response.json()["paper_id"]
    with session_factory() as db:
        paper = db.get(ExamPaper, paper_id)
        key = db.get(ExamAnswerKey, paper_id)
        assert (paper.kind, paper.status, paper.visibility, paper.source_file_id) == ("pdf", "draft", "private", 51)
        questions = [q for sec in paper.structure["sections"] for q in sec["questions"]]
        assert all(not {"answer", "correct"} & set(q) for q in questions)  # đáp án không nằm trong đề
        assert paper.structure["sections"][0]["questions"][0] == {
            "id": "1.1", "number": 1, "type": "multiple_choice", "options": ["A", "B", "C", "D"], "page": 1, "top": 120.5,
        }
        assert key.key == {
            "1.1": {"type": "multiple_choice", "correct": "B"},
            "2.1": {"type": "true_false", "correct": {"a": True, "b": False, "c": True, "d": False}},
            "3.1": {"type": "short_answer", "correct": "3,5"},
        }


def test_new_paper_is_private_and_not_listed_in_the_bank_until_marked(paper_api):
    client, _ = paper_api
    private = client.post("/teacher/exams/papers", headers=authorization(), json=pdf_paper()).json()["paper_id"]
    in_bank = client.post("/teacher/exams/papers", headers=authorization(),
                          json=pdf_paper(title="Đề vào Kho", visibility="bank")).json()["paper_id"]
    listed = [p["paper_id"] for p in client.get("/teacher/exam-bank/papers", headers=authorization()).json()]
    assert listed == [in_bank]
    # Đề riêng vẫn gắn được vào kỳ thi nháp của chính giáo viên.
    created = client.post("/teacher/exams", headers=authorization(), json={"paper_id": private})
    assert created.status_code == 201


@pytest.mark.parametrize("source_file_id", [51, 53])
def test_review_can_save_an_unused_teacher_only_bank_paper(paper_api, source_file_id):
    client, session_factory = paper_api
    url = "/teacher/exams/papers/bank"
    body = pdf_paper(source_file_id=source_file_id, visibility="private")
    response = client.post(url, headers=authorization(), json=body)
    assert response.status_code == 201
    paper_id = response.json()["paper_id"]
    assert client.post(url, headers=authorization(), json=body).json()["paper_id"] == paper_id
    with session_factory() as db:
        paper = db.get(ExamPaper, paper_id)
        assert (paper.visibility, paper.practice_grade, paper.status) == ("bank", 0, "draft")
    library_url = "/teacher/exam-bank/library"
    papers = client.get(library_url, headers=authorization()).json()
    assert [(row["paper_id"], row["uses"]) for row in papers] == [(paper_id, [])]
    assert client.get(library_url, headers=authorization(2)).json() == []
    assert client.get(f"/teacher/exams/papers/{paper_id}", headers=authorization(3)).status_code == 403
    assert client.post(url, headers=authorization(), json=pdf_paper(source_file_id=52)).status_code == 404


def test_paper_question_classification_uses_teachers_tree(paper_api):
    from app.models.material import DocumentFolderTree

    client, session_factory = paper_api
    chapter, lesson, other, exercise = ["f-" + str(uuid.uuid4()) for _ in range(4)]
    nodes = [
        {"id": chapter, "parent": "12", "kind": "folder", "name": "Đạo hàm"},
        {"id": lesson, "parent": chapter, "kind": "folder", "name": "Cực trị"},
        {"id": other, "parent": chapter, "kind": "folder", "name": "Đơn điệu"},
        {"id": exercise, "parent": lesson, "kind": "type", "name": "Dạng 2"},
    ]
    with session_factory.begin() as db:
        db.add(DocumentFolderTree(id=1, nodes=nodes, assignments={}, version=1))

    url = "/teacher/exams/papers/bank"
    tags = {"1.1": {"knowledge_id": lesson, "type_id": exercise}}
    response = client.post(url, headers=authorization(), json=pdf_paper(question_classification=tags))
    assert response.status_code == 201
    paper_id = response.json()["paper_id"]
    assert client.get(f"/teacher/exams/papers/{paper_id}", headers=authorization()).json()["question_classification"] == tags
    endpoint = f"/teacher/exams/papers/{paper_id}/topics"
    update = {"topics": {}, "previous_topics": {}, "previous_classification": tags,
              "classification_changes": {"1.1": {"knowledge_id": other, "type_id": exercise}}}
    assert client.put(endpoint, headers=authorization(), json=update).status_code == 422
    update["classification_changes"]["1.1"]["type_id"] = None
    assert client.put(endpoint, headers=authorization(), json=update).status_code == 204
    assert client.put(endpoint, headers=authorization(), json=update).status_code == 204
    stale = dict(update, classification_changes={"1.1": None})
    assert client.put(endpoint, headers=authorization(), json=stale).status_code == 409
    tags["1.1"]["knowledge_id"] = other
    response = client.post(url, headers=authorization(), json=pdf_paper(question_classification=tags))
    assert response.status_code == 422


def test_resending_the_same_client_key_returns_the_same_paper(paper_api):
    client, session_factory = paper_api
    body = pdf_paper()
    first = client.post("/teacher/exams/papers", headers=authorization(), json=body)
    again = client.post("/teacher/exams/papers", headers=authorization(), json=body)
    assert first.json() == again.json()
    with session_factory() as db:
        assert db.scalar(select(func.count()).select_from(ExamPaper)) == 1


@pytest.mark.parametrize(
    "overrides, expected",
    [
        ({"source_file_id": 52}, 404),  # tệp của giáo viên khác
        ({"source_file_id": 999}, 404),
        ({"sections": [{"questions": [{"number": 1, "type": "multiple_choice", "options": ["A", "B"], "answer": "C"}]}]}, 422),
        ({"sections": [{"questions": [{"number": 1, "type": "true_false", "answer": {"a": True}}]}]}, 422),
        ({"sections": [{"questions": [{"number": 1, "type": "short_answer", "answer": "   "}]}]}, 422),
        ({"sections": []}, 422),
        ({"visibility": "public"}, 422),
    ],
)
def test_invalid_papers_are_rejected_without_writing(paper_api, overrides, expected):
    client, session_factory = paper_api
    assert client.post("/teacher/exams/papers", headers=authorization(), json=pdf_paper(**overrides)).status_code == expected
    with session_factory() as db:
        assert db.scalar(select(func.count()).select_from(ExamPaper)) == 0


@pytest.mark.parametrize("inside_table", [False, True])
def test_reviewed_docx_content_and_answers_can_be_attached_to_a_draft(paper_api, inside_table):
    client, _ = paper_api
    headers = authorization()
    formula = {"kind": "formula", "text": "", "ref": "word/media/a.png", "latex": "x^2", "needs_conversion": False}
    block = (
        {"kind": "table", "text": "", "ref": "", "latex": "", "needs_conversion": False, "rows": [[[formula]]]}
        if inside_table else formula
    )
    content = {
        "stem": [block],
        "options": {},
        "edits": {"stem": "Tính $x^2$ khi x = 2."},
    }
    body = pdf_paper(source_file_id=53, sections=[{
        "title": "Phần III",
        "questions": [{"number": 1, "type": "short_answer", "content": content, "answer": "4"}],
    }])
    saved = client.post("/teacher/exams/papers", headers=headers, json=body)
    assert saved.status_code == 201
    paper_id = saved.json()["paper_id"]
    assert saved.json()["missing"] == []

    paper = client.get(f"/teacher/exams/papers/{paper_id}", headers=headers).json()
    assert (paper["kind"], paper["visibility"]) == ("structured", "private")
    assert paper["sections"][0]["questions"][0]["content"] == content
    assert paper["answers"] == {"1.1": "4"}

    draft = client.post("/teacher/exams", headers=headers, json={"paper_id": paper_id})
    assert draft.status_code == 201
    exam = client.get(f"/teacher/exams/{draft.json()['exam_id']}", headers=headers)
    assert exam.json()["paper_id"] == paper_id


def test_answers_can_be_completed_later_with_version_check(paper_api):
    client, _ = paper_api
    paper_id = client.post("/teacher/exams/papers", headers=authorization(), json=pdf_paper()).json()["paper_id"]
    paper = client.get(f"/teacher/exams/papers/{paper_id}", headers=authorization()).json()
    assert paper["missing"] == ["1.2"] and paper["answers"]["1.1"] == "B"
    path = f"/teacher/exams/papers/{paper_id}/answers"
    updated = client.put(path, headers=authorization(), json={"version": paper["version"], "answers": {"1.2": "D", "1.1": None}})
    assert updated.status_code == 200
    assert updated.json()["missing"] == ["1.1"]
    assert updated.json()["answers"] == {"1.2": "D", "2.1": {"a": True, "b": False, "c": True, "d": False}, "3.1": "3,5"}
    stale = client.put(path, headers=authorization(), json={"version": paper["version"], "answers": {"1.1": "A"}})
    assert stale.status_code == 409
    unknown = client.put(path, headers=authorization(), json={"version": updated.json()["version"], "answers": {"9.9": "A"}})
    assert unknown.status_code == 422


def test_locked_paper_answers_change_only_to_a_complete_key(paper_api):
    client, session_factory = paper_api
    paper_id = client.post("/teacher/exams/papers", headers=authorization(), json=pdf_paper()).json()["paper_id"]
    with session_factory.begin() as db:
        db.get(ExamPaper, paper_id).status = "locked"
        db.get(ExamPaper, paper_id).visibility = "bank"
    url = f"/teacher/exams/papers/{paper_id}/answers"
    assert client.put(url, headers=authorization(), json={"version": 1, "answers": {"1.2": "A"}}).status_code == 409
    still_missing = client.put(url, headers=authorization(), json={"scope": "bank", "version": 1, "answers": {"1.1": "C"}})
    assert still_missing.status_code == 422 and "1.2" in still_missing.json()["detail"]
    completed = client.put(url, headers=authorization(), json={"scope": "bank", "version": 1, "answers": {"1.2": "A"}})
    assert completed.status_code == 200, completed.text
    assert completed.json()["missing"] == [] and completed.json()["regraded"] == 0


def test_paper_permissions(paper_api):
    client, _ = paper_api
    paper_id = client.post("/teacher/exams/papers", headers=authorization(), json=pdf_paper()).json()["paper_id"]
    assert client.get(f"/teacher/exams/papers/{paper_id}", headers=authorization(2)).status_code == 404
    assert client.put(f"/teacher/exams/papers/{paper_id}/answers", headers=authorization(2),
                      json={"version": 1, "answers": {"1.2": "A"}}).status_code == 404
    assert client.get(f"/teacher/exams/papers/{paper_id}", headers=authorization(3)).status_code == 403
    assert client.post("/teacher/exams/papers", headers=authorization(3), json=pdf_paper()).status_code == 403
    assert client.get(f"/teacher/exams/papers/{paper_id}").status_code in (401, 403)


@pytest.mark.skipif(os.getenv("SCHEDULE_MYSQL_TESTS") != "1", reason="cần MySQL đã chạy alembic upgrade head")
def test_parallel_resends_of_one_client_key_create_one_paper_on_mysql():
    from app.modules.exams.attempts.repository import AttemptRepository
    from app.modules.exams.attempts.service import AttemptService
    from app.modules.exams.teacher.papers.repository import PaperRepository
    from app.modules.exams.teacher.papers.schemas import CreatePaperRequest
    from app.modules.exams.teacher.papers.service import PaperService

    engine = create_engine(settings.database_url, pool_size=10)
    tag = uuid.uuid4().hex[:8]
    with Session(engine) as db:
        teacher = User(full_name="gv", phone_number=f"p{tag}", hashed_password="x", role=UserRole.TEACHER)
        db.add(teacher)
        db.commit()
        teacher_id = teacher.id
    request = CreatePaperRequest.model_validate(pdf_paper(source_file_id=None))
    barrier = threading.Barrier(8)
    results: list = []

    def worker():
        with Session(engine) as db:
            barrier.wait(timeout=30)
            try:
                results.append(PaperService(PaperRepository(db), AttemptService(AttemptRepository(db))).create(teacher_id, request)[0])
            except Exception as exc:  # noqa: BLE001
                results.append(exc)

    threads = [threading.Thread(target=worker) for _ in range(8)]
    try:
        [t.start() for t in threads]
        [t.join(timeout=60) for t in threads]
        assert len(results) == 8 and len(set(results)) == 1 and isinstance(results[0], int), results
        with Session(engine) as db:
            assert db.scalar(select(func.count()).select_from(ExamPaper).where(ExamPaper.created_by == teacher_id)) == 1
    finally:
        with Session(engine) as db:
            ids = list(db.scalars(select(ExamPaper.id).where(ExamPaper.created_by == teacher_id)))
            db.execute(delete(ExamAnswerKey).where(ExamAnswerKey.paper_id.in_(ids)))
            db.execute(delete(ExamPaper).where(ExamPaper.id.in_(ids)))
            db.execute(delete(User).where(User.id == teacher_id))
            db.commit()
        engine.dispose()
