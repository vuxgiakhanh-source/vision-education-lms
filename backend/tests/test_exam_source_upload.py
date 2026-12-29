import os
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from hashlib import sha256
from io import BytesIO
from pathlib import Path
from zipfile import ZipFile

import pytest
from app.core.config import settings
from app.core.enums.user_role import UserRole
from app.models.exam_source import ExamSourceFile, ExamUploadWindow
from app.models.user import User
from app.modules.exams.teacher.imports import router as upload_router
from app.modules.exams.teacher.imports import service as upload_service
from app.modules.exams.teacher.imports.repository import ExamImportRepository
from app.modules.exams.teacher.imports.service import ExamImportService
from exam_documents import make_docx, make_pdf, opts, p, run
from exam_uploads import UPLOAD_URL, authorization
from exam_uploads import upload_client as upload_client_fixture  # noqa: F401 - pytest fixture
from exam_uploads import upload_session_factory as upload_session_fixture  # noqa: F401 - pytest fixture
from sqlalchemy import create_engine, func, select
from sqlalchemy.orm import sessionmaker
from starlette.requests import Request

PDF = b"%PDF-1.7\nSource bytes"


def test_upload_admission_precedes_multipart_and_retries_do_not_extend_wait(
    upload_client, upload_session_factory, monkeypatch,
):
    url = "/student/practice/imports/source-files"
    now = upload_service.center_local_now().replace(microsecond=0)
    monkeypatch.setattr(upload_service, "center_local_now", lambda: now)
    files = {"file": ("de.pdf", PDF)}
    headers = authorization(2)
    assert upload_client.post(UPLOAD_URL, headers=headers, files=files).status_code == 403
    for _ in range(10):
        assert upload_client.post(url, files=files, headers=headers).status_code == 415
    with monkeypatch.context() as patch:
        patch.setattr(Request, "form", lambda *a, **kw: pytest.fail("Rejected upload read multipart"))
        for elapsed in (0, 599):
            now += timedelta(seconds=elapsed)
            result = upload_client.post(url, files=files, headers=headers)
            assert result.status_code == 429
            assert int(result.headers["retry-after"]) == 600 - elapsed
    with upload_session_factory() as db:
        assert len(db.get(ExamUploadWindow, 2).attempts) == 10
        assert db.scalar(select(func.count()).select_from(ExamSourceFile)) == 0
    with upload_session_factory.begin() as db:
        db.add(User(id=4, full_name="Student", phone_number="4", hashed_password="unused",
                    role=UserRole.STUDENT, is_active=True, must_change_password=False))
    other = {"file": ("de.docx", make_docx(p(run("Câu 1. Tính 1 + 1.")), opts(b="H")))}
    assert upload_client.post(url, files=other, headers=authorization(4)).status_code == 200
    now += timedelta(seconds=1)
    assert upload_client.post(url, files=files, headers=headers).status_code == 415


def test_teacher_upload_budget_is_per_account_and_does_not_block_reading(upload_client):
    files = {"file": ("de.pdf", PDF)}
    teacher = authorization(1)
    for _ in range(30):
        result = upload_client.post(UPLOAD_URL, files=files, headers=teacher)
        assert result.status_code == 200
    source_id = result.json()["source_file_id"]
    assert upload_client.post(UPLOAD_URL, files=files, headers=teacher).status_code == 429
    assert upload_client.get(f"{UPLOAD_URL}/{source_id}", headers=teacher).status_code == 200
    assert upload_client.post(UPLOAD_URL, files=files, headers=authorization(3)).status_code == 200


@pytest.mark.skipif(os.getenv("SCHEDULE_MYSQL_TESTS") != "1", reason="requires migrated test MySQL")
def test_mysql_concurrent_uploads_share_one_budget(tmp_path):
    from threading import Barrier
    from uuid import uuid4

    engine = create_engine(settings.database_url, pool_size=12)
    factory = sessionmaker(bind=engine)
    with factory.begin() as db:
        user = User(full_name="Upload", phone_number=uuid4().hex[:10], hashed_password="x", role=UserRole.STUDENT)
        db.add(user)
        db.flush()
        uid = user.id
    ready = Barrier(12, timeout=15)

    def reserve(_):
        with factory() as db:
            service = upload_service.ExamImportService(ExamImportRepository(db), tmp_path)
            ready.wait()
            wait = service.reserve_upload(uid, 10)
            assert not db.in_transaction()
            return wait

    try:
        with ThreadPoolExecutor(max_workers=12) as workers:
            waits = list(workers.map(reserve, range(12)))
        assert waits.count(0) == 10 and sum(wait > 0 for wait in waits) == 2
    finally:
        with factory.begin() as db:
            db.delete(db.get(User, uid))
        engine.dispose()


def test_review_uses_uploaded_pdf_and_requires_ownership(upload_client):
    pdf = make_pdf([["Cau 1. Tinh gia tri cua 2 cong 2."], ["Cau 2. Tinh gia tri cua 3 cong 3."]])
    upload = upload_client.post(UPLOAD_URL, headers=authorization(1), files={"file": ("de.pdf", pdf, "application/pdf")})
    source_id = upload.json()["source_file_id"]
    review_url = f"{UPLOAD_URL}/{source_id}/review"
    assert upload_client.get(review_url, headers=authorization(2)).status_code == 403
    assert upload_client.get(review_url, headers=authorization(3)).status_code == 404

    response = upload_client.get(review_url, headers=authorization(1))
    assert response.status_code == 200
    assert response.headers["Cache-Control"] == "no-store"
    assert response.json()["sections"][0]["exam"] == 1
    questions = response.json()["sections"][0]["questions"]
    assert [(question["number"], question["page"]) for question in questions] == [(1, 1), (2, 2)]
    assert all(question["top"] > 0 for question in questions)
    # Tệp không có dấu tô hay lời giải: bộ đọc không đoán, đáp án gợi ý để trống cho cô nhập.
    assert all(question["answer"]["status"] == "missing" and question["answer"]["value"] is None for question in questions)


def test_upload_and_review_docx(upload_client, upload_session_factory, tmp_path):
    png = b"\x89PNG\r\n\x1a\n"
    document = make_docx(
        p(run("Câu 1. Tính 1 + 1.")), opts(b="H"),
        extra_files={"word/media/diagram.png": png, "word/media/unsafe.svg": b"<svg/>"},
    )
    headers = authorization(1)
    files = {"file": ("de.docx", document, "application/vnd.openxmlformats-officedocument.wordprocessingml.document")}
    upload = upload_client.post(UPLOAD_URL, headers=headers, files=files)
    assert upload.status_code == 200
    assert upload.json()["kind"] == "docx"
    source_id = upload.json()["source_file_id"]
    assert upload_client.post(UPLOAD_URL, headers=headers, files=files).json() == upload.json()

    with upload_session_factory() as db:
        source = db.get(ExamSourceFile, source_id)
        assert source.kind == "docx"
        assert source.storage_path.endswith(".docx")
        assert (tmp_path / source.storage_path).read_bytes() == document

    prefix = f"{UPLOAD_URL}/{source_id}"
    assert upload_client.get(prefix + "/review", headers=headers).status_code == 404
    assert upload_client.get(prefix + "/docx-review", headers=authorization(3)).status_code == 404
    response = upload_client.get(prefix + "/docx-review", headers=headers)
    assert response.status_code == 200
    question = response.json()["sections"][0]["questions"][0]
    assert question["kind"] == "multiple_choice"
    assert list(question["options"]) == ["A", "B", "C", "D"]
    assert question["answer"] == {"status": "suggested", "value": "B"}

    image_url = prefix + "/docx-image"
    params = {"reference": "word/media/diagram.png"}
    image = upload_client.get(image_url, headers=headers, params=params)
    assert image.status_code == 200 and image.content == png
    assert image.headers["Content-Type"] == "image/png"
    assert upload_client.get(image_url, headers=authorization(3), params=params).status_code == 404
    for path in ("word/document.xml", "word/media/unsafe.svg", "word/media/../diagram.png"):
        assert upload_client.get(image_url, headers=headers, params={"reference": path}).status_code == 404


def test_upload_uses_completed_file_when_another_upload_wins_the_rename(monkeypatch, upload_session_factory, tmp_path):
    def replace_with_competing_upload(source, destination):
        destination.write_bytes(source.read_bytes())
        raise PermissionError("Một lượt tải khác vừa hoàn tất cùng tệp.")

    monkeypatch.setattr(Path, "replace", replace_with_competing_upload)
    with upload_session_factory() as db:
        service = ExamImportService(ExamImportRepository(db), tmp_path)
        source_id, kind = service.upload_source(1, "de.pdf", BytesIO(PDF))
        assert kind == "pdf"
        assert service.upload_source(1, "ten-moi.pdf", BytesIO(PDF)) == (source_id, kind)

    with upload_session_factory() as db:
        source = db.get(ExamSourceFile, source_id)
        assert source is not None
        assert source.original_name == "de.pdf"
        assert (tmp_path / source.storage_path).read_bytes() == PDF
        assert db.scalar(select(func.count()).select_from(ExamSourceFile)) == 1


def test_upload_commits_source_and_reuses_id_for_same_teacher(upload_client, upload_session_factory, tmp_path):
    teacher = authorization(1)
    files = {"file": ("de.pdf", PDF, "application/pdf")}

    response = upload_client.post(UPLOAD_URL, headers=teacher, files=files)
    assert response.status_code == 200
    source_file_id = response.json()["source_file_id"]
    assert response.json() == {"source_file_id": source_file_id, "kind": "pdf"}

    with upload_session_factory() as db:
        source = db.get(ExamSourceFile, source_file_id)
        assert source is not None
        assert (source.owner_id, source.kind, source.original_name) == (1, "pdf", "de.pdf")
        assert (source.sha256, source.size_bytes) == (sha256(PDF).hexdigest(), len(PDF))
        assert (tmp_path / source.storage_path).read_bytes() == PDF

    retry = upload_client.post(UPLOAD_URL, headers=teacher, files=files)
    assert retry.status_code == 200
    assert retry.json() == response.json()
    another_teacher = upload_client.post(UPLOAD_URL, headers=authorization(3), files=files)
    assert another_teacher.status_code == 200
    assert another_teacher.json()["source_file_id"] != source_file_id

    papers = upload_client.get("/teacher/exam-bank/papers", headers=teacher)
    assert papers.status_code == 200
    assert papers.json() == []


@pytest.mark.parametrize(("user_id", "content", "file_limit", "status_code"), [
    (None, PDF, len(PDF), 401),
    (2, PDF, len(PDF), 403),
    (1, b"abc", len(PDF), 415),
    (1, PDF, len(PDF) - 1, 413),
    (1, None, len(PDF), 422),
])
def test_upload_rejects_invalid_request_without_saving_source(
    upload_client, upload_session_factory, tmp_path, monkeypatch, user_id, content, file_limit, status_code,
):
    monkeypatch.setattr(upload_router, "MAX_UPLOAD_BYTES", file_limit)
    files = {"file": ("de.pdf", content, "application/pdf")} if content is not None else None
    headers = authorization(user_id) if user_id is not None else {}
    response = upload_client.post(UPLOAD_URL, headers=headers, files=files)

    assert response.status_code == status_code
    assert not list(tmp_path.iterdir())
    with upload_session_factory() as db:
        assert db.scalar(select(func.count()).select_from(ExamSourceFile)) == 0


def test_upload_limit_is_exactly_50_mb(upload_client):
    headers = authorization(1)
    content = PDF.ljust(50_000_000, b" ")
    accepted = upload_client.post(UPLOAD_URL, headers=headers, files={"file": ("de.pdf", content, "application/pdf")})
    assert accepted.status_code == 200

    rejected = upload_client.post(UPLOAD_URL, headers=headers, files={"file": ("de.pdf", content + b" ", "application/pdf")})
    assert rejected.status_code == 413
    assert rejected.json()["detail"] == "Tệp đề vượt quá giới hạn 50 MB."


def _xlsx() -> bytes:
    buffer = BytesIO()
    with ZipFile(buffer, "w") as archive:
        archive.writestr("xl/workbook.xml", "<workbook/>")
    return buffer.getvalue()


@pytest.mark.parametrize(("name", "content", "hint"), [
    ("de.doc", b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + b"\0" * 100, "Save As"),
    ("de.xlsx", None, "Excel"),
])
def test_upload_of_doc_or_xlsx_explains_what_to_do(upload_client, upload_session_factory, tmp_path, name, content, hint):
    files = {"file": (name, content if content is not None else _xlsx(), "application/octet-stream")}
    response = upload_client.post(UPLOAD_URL, headers=authorization(1), files=files)

    assert response.status_code == 415
    detail = response.json()["detail"]
    assert hint in detail and ".docx" in detail
    assert not [path for path in tmp_path.rglob("*") if path.is_file()]
    with upload_session_factory() as db:
        assert db.scalar(select(func.count()).select_from(ExamSourceFile)) == 0


def test_student_review_owns_source_and_cannot_use_teacher_route(upload_client):
    path = "/student/practice/imports/source-files"
    docx = make_docx(p(run("Câu 1. Tính 1 + 1.")), opts(b="H"))
    uploaded = upload_client.post(path, files={"file": ("test.docx", docx)}, headers=authorization(2))
    assert uploaded.status_code == 200, uploaded.text
    review = f"/{uploaded.json()['source_file_id']}/docx-review"
    response = upload_client.get(path + review, headers=authorization(2))
    assert response.status_code == 200
    question = response.json()["sections"][0]["questions"][0]
    assert question["has_answer"] is True
    assert set(question) == {"number", "type", "content", "has_answer", "classification"}
    assert question["classification"]["issues"] == ["Thiếu thẻ LMS"]
    assert list(question["content"]["options"]) == list("ABCD")
    assert upload_client.get(path + review, headers=authorization(1)).status_code == 403
    assert upload_client.get(UPLOAD_URL + review, headers=authorization(1)).status_code == 404


def test_student_cannot_upload_pdf_but_teacher_can(upload_client, upload_session_factory):
    # Người dùng chốt 24/12/2026: tạm chặn học sinh tải đề PDF ở Tự luyện; giáo viên vẫn tải PDF bình thường.
    pdf = make_pdf([["Cau 1. Tinh 1 cong 1."]])
    student = upload_client.post(
        "/student/practice/imports/source-files", headers=authorization(2), files={"file": ("de.pdf", pdf, "application/pdf")},
    )
    assert student.status_code == 415
    assert "Word" in student.json()["detail"]
    with upload_session_factory() as db:
        assert db.scalar(select(func.count()).select_from(ExamSourceFile).where(ExamSourceFile.owner_id == 2)) == 0
    teacher = upload_client.post(UPLOAD_URL, headers=authorization(1), files={"file": ("de.pdf", pdf, "application/pdf")})
    assert teacher.status_code == 200 and teacher.json()["kind"] == "pdf"


def test_busy_student_readers_do_not_block_teacher_review(upload_client):
    from app.modules.exams.teacher.imports.service import STUDENT_READER_SLOTS

    docx = make_docx(p(run("Câu 1. Tính 1 + 1.")), opts(b="H"))
    files = {"file": ("de.docx", docx)}
    student_path = "/student/practice/imports/source-files"
    student_id = upload_client.post(student_path, headers=authorization(2), files=files).json()["source_file_id"]
    teacher_id = upload_client.post(UPLOAD_URL, headers=authorization(1), files=files).json()["source_file_id"]
    with STUDENT_READER_SLOTS, STUDENT_READER_SLOTS:
        busy = upload_client.get(f"{student_path}/{student_id}/docx-review", headers=authorization(2))
        assert busy.status_code == 503
        assert upload_client.get(f"{UPLOAD_URL}/{teacher_id}/docx-review", headers=authorization(1)).status_code == 200


def test_reader_runs_without_holding_a_database_transaction(upload_client, monkeypatch):
    # Bộ đọc chạy tới 25 giây: phiên DB phải trả kết nối trước đó để không chiếm pool.
    import subprocess as real_subprocess

    from app.modules.exams.teacher.imports import service as import_service

    seen = []
    original_run = real_subprocess.run
    original_init = import_service.ExamImportService.__init__

    def remember(self, repository, *args, **kwargs):
        original_init(self, repository, *args, **kwargs)
        seen.append(repository.db)

    def checked_run(*args, **kwargs):
        assert seen and not any(db.in_transaction() for db in seen)
        return original_run(*args, **kwargs)

    docx = make_docx(p(run("Câu 1. Tính 1 + 1.")), opts(b="H"))
    monkeypatch.setattr(import_service.ExamImportService, "__init__", remember)
    monkeypatch.setattr(import_service.subprocess, "run", checked_run)
    source_id = upload_client.post(UPLOAD_URL, headers=authorization(1), files={"file": ("de.docx", docx)}).json()["source_file_id"]
    assert upload_client.get(f"{UPLOAD_URL}/{source_id}/docx-review", headers=authorization(1)).status_code == 200


def test_student_preview_hides_solutions_and_saves_only_complete_keys(upload_client, upload_session_factory):
    from uuid import uuid4

    from app.models.exam_paper import ExamAnswerKey, ExamPaper

    path = "/student/practice/imports/source-files"
    headers = authorization(2)
    docx = make_docx(
        p(run("PHẦN I. Trắc nghiệm nhiều phương án lựa chọn")),
        p(run("Câu 1. Tính 1 + 1.")), opts(b="H"),
        p(run("Câu 2. Tính 2 + 1.")), p(run("Lời giải")), p(run("Chọn A")), opts(b="H"),
        p(run("PHẦN II. Trắc nghiệm đúng sai")),
        p(run("Câu 1. Xét các mệnh đề.")), p(run("a) Một. b) Hai. c) Ba. d) Bốn.")),
        p(run("Lời giải: a) Đúng, b) Sai, c) Đúng.")),
        p(run("Câu 2. Xét các mệnh đề.")), p(run("a) Một. b) Hai. c) Ba. d) Bốn.")),
        p(run("Lời giải: a) Đúng, b) Sai, c) Đúng, d) Sai.")),
    )
    upload = upload_client.post(path, files={"file": ("de.docx", docx)}, headers=headers)
    url = f"{path}/{upload.json()['source_file_id']}"
    preview = upload_client.get(url + "/docx-review", headers=headers)
    assert all(text not in preview.text for text in ('"answer"', "Lời giải", "Chọn A", "solution"))
    assert [[q["has_answer"] for q in s["questions"]] for s in preview.json()["sections"]] == [
        [True, False], [False, True],
    ]
    params = {"kind": "docx", "exam": 1, "title": "Đề tự luyện", "client_key": str(uuid4())}
    saved = upload_client.post(url + "/save", headers=headers, params=params)
    assert saved.status_code == 201, saved.text
    assert set(saved.json()["missing"]) == {"1.2", "2.1"}
    assert upload_client.post(url + "/save", headers=headers, params=params).json() == saved.json()
    with upload_session_factory() as db:
        key = db.scalar(select(ExamAnswerKey).where(ExamAnswerKey.paper_id == saved.json()["paper_id"])).key
        assert key["1.1"]["correct"] == "B"
        assert key["2.2"]["correct"] == {"a": True, "b": False, "c": True, "d": False}

    # Học sinh sửa chữ của đề trước khi lưu: máy chủ kiểm từng phần sửa, đáp án giữ nguyên.
    def save_with(edits):
        return upload_client.post(url + "/save", headers=headers, json={"edits": edits},
                                  params={**params, "client_key": str(uuid4())})
    for bad in ({"3.1": {"stem": "x"}}, {"1.9": {"stem": "x"}}, {"1.1": {"F": "x"}}, {"2.1": {"A": "x"}},
                {"1.1": {"stem": "  "}}, {"1.1": {"stem": "Xem [[hình 1]]"}}, {"1.1": {"stem": "x" * 5001}},
                {"1.1": {"answer": "A"}}, {"0.1": {"stem": "x"}}):
        assert save_with(bad).status_code == 422, bad
    edited = save_with({"1.1": {"stem": " Tính $1+1$. ", "B": "Hai"}, "2.2": {"a": "Mệnh đề một"}})
    assert edited.status_code == 201, edited.text
    with upload_session_factory() as db:
        paper = db.get(ExamPaper, edited.json()["paper_id"])
        first, second = paper.structure["sections"]
        assert first["questions"][0]["content"]["edits"] == {"stem": "Tính $1+1$.", "B": "Hai"}
        assert first["questions"][0]["content"]["stem"][0]["text"].strip() == "Tính 1 + 1."
        assert "edits" not in first["questions"][1]["content"] or not first["questions"][1]["content"]["edits"]
        assert second["questions"][1]["content"]["edits"] == {"a": "Mệnh đề một"}
        key = db.scalar(select(ExamAnswerKey).where(ExamAnswerKey.paper_id == paper.id)).key
        assert key["1.1"]["correct"] == "B"


def test_student_word_tags_and_key_after_answer(upload_client, upload_session_factory):
    from uuid import uuid4

    from app.models.exam_paper import PaperCategories
    from app.models.material import DocumentFolderTree
    from app.models.student import Student

    chapter, lesson, kind = [f"f-{uuid4()}" for _ in range(3)]
    with upload_session_factory.begin() as db:
        db.add(Student(user_id=2, grade=12))
        db.add(PaperCategories(id=1, version=1, names=["Tổng ôn"]))
        db.add(DocumentFolderTree(id=1, version=1, assignments={}, nodes=[
            {"id": chapter, "name": "Hàm số", "parent": "11", "kind": "folder"},
            {"id": lesson, "name": "Đạo hàm", "parent": chapter, "kind": "folder"},
            {"id": kind, "name": "Tính đạo hàm", "parent": lesson, "kind": "type"},
        ]))
    headers = authorization(2)
    base = "/student/practice"
    prompt = upload_client.get(base + "/imports/word-prompt", headers=headers).json()["prompt"]
    assert lesson in prompt and kind in prompt
    docx = make_docx(
        p(run(f"Câu 1. [[LMS:{lesson}|{kind}|2|11|Tổng ôn]] Tính đạo hàm.")), opts(),
        p(run("Lời giải")), p(run("Chọn B")),
        p(run(f"Câu 2. [[LMS:{lesson}|sai|9]] Bài khác.")), opts(),
        p(run("Câu 3. [[LMS:sai]] Sai mã.")), opts(),
        p(run("PHẦN II. Trắc nghiệm đúng sai")),
        p(run("Câu 1. Xét các mệnh đề.")), p(run("a) Một. b) Hai. c) Ba. d) Bốn.")),
        p(run("Lời giải: a) Đúng, b) Sai, c) Đúng, d) Sai.")),
        p(run("PHẦN III. Trả lời ngắn")),
        p(run("Câu 1. Tính tổng.")), p(run("Đáp án: 12")),
    )
    path = base + "/imports/source-files"
    upload = upload_client.post(path, files={"file": ("de.docx", docx)}, headers=headers)
    url = f"{path}/{upload.json()['source_file_id']}"
    preview = upload_client.get(url + "/docx-review", headers=headers)
    assert preview.status_code == 200, preview.text
    assert "Tổng ôn" in preview.json()["categories"]
    assert preview.json()["sections"][0]["paper_labels"] == {"grade": 11, "category": "Tổng ôn"}
    a, b, c = preview.json()["sections"][0]["questions"]
    assert a["classification"] == {"labels": ["Khối 11", "Hàm số", "Đạo hàm", "Tính đạo hàm", "Thông hiểu"], "issues": []}
    assert a["has_answer"] and "Chọn B" not in preview.text and "LMS:" not in preview.text
    assert len(b["classification"]["issues"]) == 2
    assert c["classification"]["issues"] == ["Sai cú pháp thẻ LMS"]
    saved = upload_client.post(url + "/save", headers=headers, params={
        "kind": "docx", "title": "Đề luyện", "exam": 1, "grade": 12, "category": "Tổng ôn", "client_key": str(uuid4())})
    assert saved.status_code == 201, saved.text
    papers = upload_client.get(base + "/papers", headers=headers).json()["papers"]
    stored = next(p for p in papers if p["id"] == saved.json()["paper_id"])
    assert (stored["grade"], stored["category"]) == (12, "Tổng ôn")
    bank = upload_client.get(base + "/questions", headers=headers)
    assert "Chọn B" not in bank.text and '"correct":' not in bank.text
    item = next(q for q in bank.json() if q["question"]["id"] == "1.1")
    assert (item["grade"], item["lesson"], item["exercise_type"], item["difficulty"]) == (
        11, "Đạo hàm", "Tính đạo hàm", "Thông hiểu")
    check = upload_client.post(f"{base}/questions/{item['paper_id']}/1.1", headers=headers,
                               json={"action": "answer", "answer": "A", "client_key": str(uuid4())})
    assert check.json()["correct"] == "B"
    def submit(qid, answer):
        return upload_client.post(f"{base}/questions/{item['paper_id']}/{qid}", headers=headers,
                                  json={"action": "answer", "answer": answer, "client_key": str(uuid4())})
    assert submit("2.1", {"a": True}).status_code == 422
    assert submit("2.1", dict.fromkeys("abcd", False)).json()["correct"] == {"a": True, "b": False, "c": True, "d": False}
    assert submit("3.1", " ").status_code == 422
    assert submit("3.1", "11").json()["correct"] == "12"
