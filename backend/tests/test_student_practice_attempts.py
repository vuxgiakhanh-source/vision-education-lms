from datetime import datetime, timedelta
from uuid import uuid4
from zipfile import ZIP_STORED, ZipFile

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import sessionmaker

from app.core import clock
from app.core.config import settings
from app.core.enums.user_role import UserRole
from app.core.security import create_access_token
from app.database.database import get_session_factory
from app.main import app
from app.models.classroom import Class
from app.models.exam import Exam, ExamParticipant
from app.models.exam_attempt import ExamAttempt
from app.models.exam_paper import ExamAnswerKey, ExamPaper
from app.models.exam_source import ExamSourceFile
from app.models.practice import PracticeAttempt
from app.models.student import Student
from app.models.user import User
from app.modules.practice.student.repository import StudentPracticeRepository

NOW = datetime(2027, 3, 10, 9)
PAST = NOW - timedelta(days=3)
TEACHER, STUDENT, OTHER, GRADE_11_STUDENT = 1, 2, 3, 4
PAPER, PRIVATE_PAPER, DOCX_PAPER = 1, 2, 3
PDF = b"%PDF-1.4 de luyen"
PNG = b"\x89PNG\r\n\x1a\nanh"
IMAGE = "word/media/image1.png"
DOCX_STRUCTURE = {"sections": [{"title": "I", "questions": [
    {"id": "d1", "number": 1, "type": "multiple_choice", "options": ["A", "B", "C", "D"],
     "content": {"stem": [{"kind": "image", "ref": IMAGE}], "options": {}, "edits": {}}},
]}]}
STRUCTURE = {"sections": [
    {"title": "PHẦN I", "questions": [
        {"id": "q1", "number": 1, "type": "multiple_choice", "options": ["A", "B", "C", "D"], "answer": "B"},
        {"id": "q2", "number": 2, "type": "true_false", "statements": ["a", "b", "c", "d"]},
    ]},
    {"title": "PHẦN II", "questions": [{"id": "q3", "number": 3, "type": "short_answer"}]},
]}
KEY = {
    "q1": {"type": "multiple_choice", "correct": "B"},
    "q2": {"type": "true_false", "correct": {"a": True, "b": False, "c": True, "d": False}},
    "q3": {"type": "short_answer", "correct": "3,5"},
}
TF_HALF = {"a": True, "b": False, "c": False, "d": True}  # 2/4 ý đúng


def auth(uid):
    return {"Authorization": "Bearer " + create_access_token({"id": uid}, timedelta(minutes=5))}


class Clock:
    now = NOW


@pytest.fixture
def api(sqlite_engine, monkeypatch, tmp_path):
    factory = sessionmaker(bind=sqlite_engine)
    (tmp_path / str(TEACHER)).mkdir()
    (tmp_path / str(TEACHER) / "de.pdf").write_bytes(PDF)
    with ZipFile(tmp_path / str(TEACHER) / "de.docx", "w", ZIP_STORED) as docx:
        docx.writestr(IMAGE, PNG)
        docx.writestr("word/media/khac.png", PNG)  # có trong tệp nhưng không thuộc đề: vẫn không được xem
    with factory.begin() as db:
        for uid in range(1, 5):
            db.add(User(id=uid, full_name=f"Người {uid}", phone_number=str(uid), hashed_password="unused",
                        role=UserRole.TEACHER if uid == TEACHER else UserRole.STUDENT, must_change_password=False))
        db.flush()
        db.add_all([Student(user_id=STUDENT, grade=12), Student(user_id=OTHER, grade=12),
                    Student(user_id=GRADE_11_STUDENT, grade=11),
                    Class(id=1, name="12A", grade=12, starts_at=PAST - timedelta(days=90))])
        db.add(ExamSourceFile(id=1, owner_id=TEACHER, kind="pdf", original_name="de.pdf", sha256="0" * 64,
                              size_bytes=len(PDF), storage_path=f"{TEACHER}/de.pdf", created_at=PAST))
        db.add(ExamSourceFile(id=2, owner_id=TEACHER, kind="docx", original_name="de.docx", sha256="1" * 64,
                              size_bytes=1, storage_path=f"{TEACHER}/de.docx", created_at=PAST))
        db.flush()
        for paper_id, visibility, kind, source, structure, key in [
            (PAPER, "bank", "pdf", 1, STRUCTURE, KEY), (PRIVATE_PAPER, "private", "pdf", 1, STRUCTURE, KEY),
            (DOCX_PAPER, "bank", "structured", 2, DOCX_STRUCTURE, {"d1": {"type": "multiple_choice", "correct": "A"}}),
        ]:
            db.add(ExamPaper(id=paper_id, created_by=TEACHER, title=f"Đề {paper_id}", kind=kind, source_file_id=source,
                             structure=structure, structure_hash="0" * 64, status="locked", visibility=visibility,
                             created_at=PAST))
            db.add(ExamAnswerKey(paper_id=paper_id, key=key, scoring={}, version=3))
            db.flush()
            db.add(Exam(id=paper_id, paper_id=paper_id, created_by=TEACHER, title="Kỳ thi", status="published",
                        opens_at=PAST, closes_at=PAST + timedelta(hours=2), duration_minutes=45,
                        results_visible_at=PAST + timedelta(hours=3), created_at=PAST - timedelta(days=1)))
            db.flush()
            db.add(ExamParticipant(exam_id=paper_id, student_id=OTHER, added_via="class", class_id=1))
    Clock.now = NOW
    monkeypatch.setattr(clock, "center_local_now", lambda: Clock.now)
    monkeypatch.setattr(settings, "exam_source_storage_root", tmp_path)
    monkeypatch.setitem(app.dependency_overrides, get_session_factory, lambda: factory)
    with TestClient(app) as client:
        yield client, factory


def start(client, uid=STUDENT, paper_id=PAPER):
    return client.post(f"/student/practice/papers/{paper_id}/attempts", headers=auth(uid))


def url(attempt_id, path=""):
    return f"/student/practice/attempts/{attempt_id}{path}"


def stored(factory, attempt_id):
    with factory() as db:
        return db.get(PracticeAttempt, attempt_id)


def test_random_history_order_retry_isolation_and_revocation(api):
    client, factory = api
    student = auth(STUDENT)
    history = "/student/practice/history"
    progress = {"key": str(uuid4()), "index": 0, "total": 2, "topic": "Đạo hàm", "elapsed": 12}
    first = {"action": "answer", "answer": "B", "client_key": str(uuid4()), "random_set": progress}
    last = {**first, "client_key": str(uuid4()), "random_set": {**progress, "index": 1}}
    one = f"/student/practice/questions/{PAPER}/q1"
    two = f"/student/practice/questions/{DOCX_PAPER}/d1"
    assert client.post(two, json=last, headers=student).status_code == 422
    for _ in range(2):
        assert client.post(one, json=first, headers=student).json()["status"] == "correct"
    assert client.get(history, headers=student).json() == []
    assert client.post(one, json=last, headers=student).status_code == 422
    Clock.now = NOW + timedelta(seconds=23)
    for _ in range(2):
        assert client.post(two, json=last, headers=student).json()["status"] == "wrong"
    [item] = client.get(history, headers=student).json()
    assert (item["seconds"], item["checked"], item["correct"], item["question_count"]) == (35, 2, 1, 2)
    assert "Đạo hàm" in item["paper_title"]
    assert "answer" not in item
    review = history + "/random/" + str(item["random_id"])
    assert client.get(review, headers=auth(OTHER)).status_code == 404
    assert client.get(history, headers=auth(OTHER)).json() == []
    rows = client.get(review, headers=student).json()
    assert [row["item"]["question"]["id"] for row in rows] == ["q1", "d1"]
    assert [row["result"]["correct"] for row in rows] == ["B", "A"]
    assert [row["result"]["answer"] for row in rows] == ["B", "B"]
    with factory.begin() as db:
        db.get(ExamPaper, PAPER).practice_grade = 0
    revoked, visible = client.get(review, headers=student).json()
    assert revoked == {"item": None, "result": None}
    assert visible == rows[1]
    assert client.get(history, headers=student).json() == [item]
    summary = client.get("/student/practice/question-summary", headers=student).json()
    assert sorted(right for row in summary for _, _, right in row["singles"]) == [False, True]
    assert all("question" not in row and "answer" not in row for row in summary)


def test_saved_collection_rechecks_teacher_access(api):
    client, factory = api
    headers = auth(STUDENT)
    body = {"id": str(uuid4()), "title": "Bài ôn", "questions": [[PAPER, "q1"]]}
    assert client.post("/student/practice/collections", headers=headers, json=body).status_code == 204
    with factory.begin() as db:
        db.get(ExamPaper, PAPER).practice_grade = 0
    draw = {"key": str(uuid4()), "collection_id": body["id"], "questions": body["questions"]}
    assert client.post("/student/practice/random/current", headers=headers, json=draw).status_code == 422
    assert client.get("/student/practice/random/current", headers=headers).json() is None


def test_saved_collection_mixed_sources_private_replay_and_removal(api):
    client, _ = api
    headers = auth(STUDENT)
    base = "/student/practice"
    url = base + "/collections"
    question = {"title": "Câu riêng", "client_key": str(uuid4()), "sections": [{"questions": [
        {"number": 1, "type": "short_answer", "answer": "4",
         "content": {"stem": [{"kind": "text", "text": "2+2", "latex": "", "ref": "", "needs_conversion": False}], "options": {}}}
    ]}]}
    pid = client.post(base + "/questions", headers=headers, json=question).json()["paper_id"]
    pairs = [[pid, "1.1"], [PAPER, "q1"]]
    body = {"id": str(uuid4()), "title": "Ôn tập", "questions": pairs}
    assert client.post(url, headers=auth(OTHER), json=body).status_code == 422
    for _ in range(2):
        assert client.post(url, headers=headers, json=body).status_code == 204
    def saved():
        return client.get(base + "/papers", headers=headers).json().get("collections", [])
    assert len(saved()) == 1
    assert not client.get(base + "/papers", headers=auth(OTHER)).json().get("collections")
    draw = {"key": str(uuid4()), "collection_id": body["id"], "questions": pairs}
    current = base + "/random/current"
    assert client.post(current, headers=headers, json=draw).json()["title"] == body["title"]
    assert saved()[0]["status"] == "in-progress"
    for index, (source, qid) in enumerate(pairs):
        progress = {"key": draw["key"], "total": 2, "index": index, "elapsed": 10}
        payload = {"client_key": str(uuid4()), "action": "answer", "answer": ["4", "B"][index], "random_set": progress}
        assert client.post(f"{base}/questions/{source}/{qid}", headers=headers, json=payload).json()["status"] == "correct"
    assert saved()[0]["status"] == "attempted"
    history = client.get(base + "/history", headers=headers).json()[0]
    assert history["paper_title"] == body["title"]
    review = client.get(base + "/history/random/" + str(history["random_id"]), headers=headers).json()
    assert [r["item"]["owner"] for r in review] == ["student", "teacher"]
    assert client.post(current, headers=headers, json={**draw, "key": str(uuid4())}).status_code == 200
    path = url + "/" + body["id"]
    assert client.delete(path, headers=auth(OTHER)).status_code == 404
    assert client.delete(path, headers=headers).status_code == 204
    assert not saved()
    assert client.get(current, headers=headers).json() is None
    assert client.post(current, headers=headers, json=draw).status_code == 422


def test_pending_random_draw_resume_is_ordered_private_and_replaceable(api):
    client, factory = api
    url = "/student/practice/random/current"
    headers = auth(STUDENT)
    draw = {"key": str(uuid4()), "questions": [[PAPER, "q1"], [DOCX_PAPER, "d1"]]}
    first, last = f"/student/practice/questions/{PAPER}/q1", f"/student/practice/questions/{DOCX_PAPER}/d1"
    assert client.post(url, headers=headers, json={**draw, "questions": [[PAPER, "q1"]]*2}).status_code == 422
    for _ in range(2):
        assert client.post(url, headers=headers, json=draw).json()["answered"] == 0
    assert client.get(url, headers=auth(OTHER)).json() is None
    assert client.get(url, headers=headers).json()["questions"] == draw["questions"]
    replacement = {**draw, "key": str(uuid4())}
    assert client.post(url, headers=headers, json=replacement).status_code == 422
    def answer(index, key):
        return {"action": "answer", "answer": "B", "client_key": str(uuid4()),
                "random_set": {"key": key, "total": 2, "index": index, "elapsed": 10 + index}}
    assert client.post(last, headers=headers, json=answer(0, draw["key"])).status_code == 422
    assert client.post(url, headers=headers, json={**replacement, "replace_key": draw["key"]}).status_code == 200
    assert client.post(first, headers=headers, json=answer(0, draw["key"])).status_code == 422
    saved = answer(0, replacement["key"])
    for _ in range(2):
        assert client.post(first, headers=headers, json=saved).status_code == 200
    Clock.now = NOW + timedelta(days=1)
    pending = client.get(url, headers=headers).json()
    assert pending["answered"] == pending["correct"] == pending["checked"] == 1
    assert pending["elapsed"] == 10
    assert client.post(last, headers=headers, json=answer(1, replacement["key"])).status_code == 200
    assert client.get(url, headers=headers).json() is None
    [item] = client.get("/student/practice/history", headers=headers).json()
    assert item["seconds"] == 11 and item["correct"] == 1 and item["checked"] == 2
    assert client.post(url, headers=headers, json={**draw, "key": str(uuid4())}).status_code == 200


def test_standalone_paper_settings_and_access(api):
    client, factory = api
    with factory.begin() as db:
        db.add(ExamPaper(id=20, created_by=TEACHER, title="Ôn tập", kind="structured", structure=DOCX_STRUCTURE,
                         structure_hash="a" * 64, status="draft", visibility="bank", created_at=PAST))
        db.add(ExamAnswerKey(paper_id=20, key={"d1": KEY["q1"]}, scoring={}))
    path = "/teacher/exams/papers/20/topics"
    practice = {"grade": 12, "difficulties": {"d1": "Vận dụng"}}
    payload = {"previous_topics": {}, "topics": {"d1": "Đạo hàm"}, "practice": practice,
               "previous_practice": {"grade": None, "difficulties": {}}}
    assert start(client, paper_id=20).status_code == 404
    assert client.put(path, headers=auth(STUDENT), json=payload).status_code == 403
    assert client.put("/teacher/exams/papers/2/topics", headers=auth(TEACHER),
                      json={**payload, "topics": {}, "practice": {"grade": 12}}).status_code == 422
    for _ in range(2):
        assert client.put(path, headers=auth(TEACHER), json=payload).status_code == 204
    assert client.get(path, headers=auth(TEACHER)).json()["practice"] == practice
    assert client.put(path, headers=auth(TEACHER), json={**payload, "practice": {"grade": 11}}).status_code == 409
    assert start(client, uid=GRADE_11_STUDENT, paper_id=20).status_code == 404
    questions = client.get("/student/practice/questions", headers=auth(STUDENT)).json()
    question = next(q for q in questions if q["paper_id"] == 20)
    assert (question["topic"], question["difficulty"]) == ("Đạo hàm", "Vận dụng")
    assert "correct" not in question["question"]
    attempt = client.post("/student/practice/papers/20/attempts?duration=25", headers=auth(STUDENT)).json()
    assert attempt["duration_minutes"] == 25
    assert client.get(url(attempt["attempt_id"]), headers=auth(STUDENT)).status_code == 200
    assert client.put(path, headers=auth(TEACHER), json={**payload, "previous_practice": practice,
                      "practice": {"grade": 0}}).status_code == 204
    assert client.get(url(attempt["attempt_id"]), headers=auth(STUDENT)).status_code == 410


def test_manual_practice_does_not_expose_an_upcoming_exam(api):
    client, factory = api
    with factory.begin() as db:
        db.get(ExamPaper, PAPER).practice_grade = 12
        db.get(Exam, PAPER).closes_at = NOW + timedelta(hours=1)
    assert start(client).status_code == 404
    questions = client.get("/student/practice/questions", headers=auth(STUDENT)).json()
    assert all(q["paper_id"] != PAPER for q in questions)


def test_history_and_status_follow_the_student_and_current_access(api):
    client, factory = api
    history = "/student/practice/history"

    def paper_status(uid):
        papers = client.get("/student/practice/papers", headers=auth(uid)).json()["papers"]
        return next(p["status"] for p in papers if p["id"] == PAPER)

    attempt_id = start(client).json()["attempt_id"]
    assert paper_status(STUDENT) == "in-progress"
    assert client.get(history, headers=auth(STUDENT)).json() == []
    Clock.now = NOW + timedelta(minutes=3)
    client.post(url(attempt_id, "/submit"), headers=auth(STUDENT),
                json={"version": 0, "answers": {"q1": "B", "q2": TF_HALF}})
    assert paper_status(STUDENT) == "attempted"
    assert paper_status(OTHER) == "unattempted"
    assert client.get(history, headers=auth(OTHER)).json() == []
    response = client.get(history, headers=auth(STUDENT))
    assert response.headers["cache-control"] == "no-store"
    item, = response.json()
    assert (item["correct"], item["checked"], item["practiced"], item["seconds"]) == (1, 2, 2, 180)
    assert "answers" not in item and "results" not in item and "correct_answers" not in item
    start(client)
    assert paper_status(STUDENT) == "in-progress"
    close_paper(factory)
    assert client.get(history, headers=auth(STUDENT)).json() == []


def test_history_settles_expired_attempt_once_and_uses_center_dates(api):
    client, _ = api
    start(client)
    Clock.now = NOW + timedelta(days=29)
    for _ in range(2):
        item, = client.get("/student/practice/history", headers=auth(STUDENT)).json()
        assert (item["days_ago"], item["seconds"], item["checked"]) == (29, 2700, 0)
    Clock.now = NOW + timedelta(days=30)
    assert client.get("/student/practice/history", headers=auth(STUDENT)).json() == []
    path = "/student/practice/history/extended"
    assert client.get(path + "?days=31", headers=auth(STUDENT)).json()[0]["days_ago"] == 30
    assert client.get(path + "?days=366", headers=auth(OTHER)).json() == []
    assert client.get(path + "?days=367", headers=auth(STUDENT)).status_code == 422


def test_start_is_idempotent_and_hides_the_key(api):
    client, factory = api
    first = start(client)
    assert first.status_code == 200
    assert first.headers["cache-control"] == "no-store"
    body = first.json()
    assert start(client).json()["attempt_id"] == body["attempt_id"]
    assert body["status"] == "in_progress" and body["result"] is None
    assert body["duration_minutes"] == 45 and body["question_count"] == 3 and body["paper_title"] == "Đề 1"
    assert body["deadline_at"] == "2027-03-10T09:45:00+07:00"
    assert [q["id"] for s in body["paper"]["sections"] for q in s["questions"]] == ["q1", "q2", "q3"]
    for response in (first, client.get(url(body["attempt_id"]), headers=auth(STUDENT))):
        text = response.text.lower()
        # Không có khóa đáp án, trường "answer" lẫn trong structure, hay đáp số.
        assert '"correct' not in text and '"answer"' not in text and "3,5" not in text
    with factory() as db:
        assert db.scalar(select(func.count()).select_from(PracticeAttempt)) == 1


def test_concurrent_start_reuses_the_attempt_that_won(api, monkeypatch):
    client, _ = api
    first = start(client).json()["attempt_id"]
    real = StudentPracticeRepository.open_attempt
    calls = []

    def missed_first_read(self, student_id, paper_id, **options):
        calls.append(options)
        return None if len(calls) == 1 else real(self, student_id, paper_id, **options)

    # Lần đọc đầu không thấy lượt (yêu cầu kia chưa commit), INSERT đụng UNIQUE rồi đọc lại lượt đã có.
    monkeypatch.setattr(StudentPracticeRepository, "open_attempt", missed_first_read)
    response = start(client)
    assert response.status_code == 200 and response.json()["attempt_id"] == first
    assert calls == [{}, {"lock": True}]  # đọc lại phải là đọc khóa để thấy dòng vừa commit trên MySQL


def test_open_key_allows_only_one_open_attempt_per_paper(api):
    _, factory = api
    values = dict(student_id=STUDENT, paper_id=PAPER, paper_title="Đề", question_count=3, duration_minutes=45,
                  started_at=NOW, deadline_at=NOW, answers={}, answers_version=0)
    with factory.begin() as db:
        db.add(PracticeAttempt(**values, status="submitted", open_key=None))
        db.add(PracticeAttempt(**values, status="submitted", open_key=None))
        db.add(PracticeAttempt(**values, status="in_progress", open_key=1))
    with pytest.raises(Exception, match="UNIQUE"), factory.begin() as db:
        db.add(PracticeAttempt(**values, status="in_progress", open_key=1))


def test_other_student_cannot_touch_the_attempt(api):
    client, _ = api
    attempt_id = start(client).json()["attempt_id"]
    assert client.get(url(attempt_id), headers=auth(OTHER)).status_code == 404
    assert client.put(url(attempt_id, "/answers"), json={"answers": {}, "version": 0}, headers=auth(OTHER)).status_code == 404
    assert client.post(url(attempt_id, "/submit"), json={}, headers=auth(OTHER)).status_code == 404
    assert client.get(url(attempt_id, "/paper-file"), headers=auth(OTHER)).status_code == 404
    assert client.get(url(attempt_id, "/paper-file"), headers=auth(STUDENT)).content == PDF


def test_start_on_ineligible_paper_or_for_teacher_is_rejected(api):
    client, _ = api
    assert start(client, paper_id=PRIVATE_PAPER).status_code == 404
    assert start(client, paper_id=999).status_code == 404
    assert start(client, uid=GRADE_11_STUDENT).status_code == 404
    assert start(client, uid=TEACHER).status_code == 403


def test_save_uses_version_and_rejects_bad_answers(api):
    client, _ = api
    attempt_id = start(client).json()["attempt_id"]
    save = lambda body: client.put(url(attempt_id, "/answers"), json=body, headers=auth(STUDENT))  # noqa: E731
    ok = save({"answers": {"q1": "A"}, "version": 0})
    assert ok.status_code == 200 and ok.json()["answers_version"] == 1
    assert save({"answers": {"q1": "A"}, "version": 0}).json()["answers_version"] == 1  # gửi lại đúng nội dung
    conflict = save({"answers": {"q1": "C"}, "version": 0})
    assert conflict.status_code == 409
    assert conflict.json()["detail"] == {"code": "version_conflict", "message": "Bản lưu trên máy chủ đã khác.",
                                         "server_answers": {"q1": "A"}, "server_version": 1}
    assert save({"answers": {"q2": {"a": "true"}}, "version": 1}).status_code == 422


def test_save_after_deadline_auto_submits_last_saved_answers(api):
    client, factory = api
    attempt_id = start(client).json()["attempt_id"]
    client.put(url(attempt_id, "/answers"), json={"answers": {"q1": "B", "q2": TF_HALF}, "version": 0}, headers=auth(STUDENT))

    Clock.now = NOW + timedelta(minutes=46)
    late = client.put(url(attempt_id, "/answers"), json={"answers": {"q3": "3.5"}, "version": 1}, headers=auth(STUDENT))
    assert late.status_code == 410 and late.json()["detail"]["status"] == "auto_submitted"
    attempt = stored(factory, attempt_id)
    assert attempt.status == "auto_submitted" and attempt.open_key is None
    assert attempt.answers == {"q1": "B", "q2": TF_HALF} and attempt.correct_count == 1
    assert attempt.submitted_at == attempt.deadline_at and attempt.answer_key_version == 3
    result = client.get(url(attempt_id), headers=auth(STUDENT)).json()["result"]
    assert result["questions"] == {"q1": {"status": "correct"}, "q2": {"status": "partial", "right": 2, "total": 4},
                                   "q3": {"status": "blank"}}


def test_submit_shows_result_once_and_is_idempotent(api):
    client, factory = api
    attempt_id = start(client).json()["attempt_id"]
    answers = {"q1": "C", "q2": TF_HALF, "q3": "3.5"}
    first = client.post(url(attempt_id, "/submit"), json={"answers": answers, "version": 0}, headers=auth(STUDENT))
    assert first.status_code == 200
    body = first.json()
    assert body["status"] == "submitted" and body["answers"] == answers and body["answers_version"] == 1
    assert body["late"] is False
    assert body["result"] == {
        "correct_count": 1, "question_count": 3, "statement_right": 2, "statement_total": 4,
        "questions": {"q1": {"status": "wrong"}, "q2": {"status": "partial", "right": 2, "total": 4},
                      "q3": {"status": "correct"}},
        "correct_answers": {"q1": "B", "q2": KEY["q2"]["correct"], "q3": "3,5"},
    }
    Clock.now = NOW + timedelta(minutes=5)
    again = client.post(url(attempt_id, "/submit"), json={"answers": {"q1": "B"}, "version": 1}, headers=auth(STUDENT))
    assert again.json()["result"] == body["result"] and again.json()["submitted_at"] == body["submitted_at"]
    assert client.put(url(attempt_id, "/answers"), json={"answers": {}, "version": 1}, headers=auth(STUDENT)).status_code == 410
    # Luyện không giới hạn: nộp xong bắt đầu lại là lượt mới.
    assert start(client).json()["attempt_id"] != attempt_id
    with factory() as db:
        assert db.scalar(select(func.count()).select_from(ExamAttempt)) == 0


def test_submit_without_answers_grades_saved_copy_and_stale_version_conflicts(api):
    client, _ = api
    attempt_id = start(client).json()["attempt_id"]
    client.put(url(attempt_id, "/answers"), json={"answers": {"q1": "B"}, "version": 0}, headers=auth(STUDENT))
    stale = client.post(url(attempt_id, "/submit"), json={"answers": {"q1": "A"}, "version": 0}, headers=auth(STUDENT))
    assert stale.status_code == 409
    stale_tab = client.post(url(attempt_id, "/submit"), json={"version": 0}, headers=auth(STUDENT))
    assert stale_tab.status_code == 409
    done = client.post(url(attempt_id, "/submit"), json={}, headers=auth(STUDENT)).json()
    assert done["answers"] == {"q1": "B"} and done["result"]["correct_count"] == 1


def test_paper_reused_for_new_exam_blocks_and_cancels_attempt(api):
    client, factory = api
    attempt_id = start(client).json()["attempt_id"]
    with factory.begin() as db:
        db.add(Exam(id=10, paper_id=PAPER, created_by=TEACHER, status="draft", created_at=NOW))

    assert client.get(url(attempt_id), headers=auth(STUDENT)).status_code == 410
    assert stored(factory, attempt_id).status == "cancelled"
    assert client.put(url(attempt_id, "/answers"), json={"answers": {}, "version": 0}, headers=auth(STUDENT)).status_code == 410
    assert client.post(url(attempt_id, "/submit"), json={}, headers=auth(STUDENT)).status_code == 410
    assert client.get(url(attempt_id, "/paper-file"), headers=auth(STUDENT)).status_code == 410
    assert start(client).status_code == 404


def test_submitted_result_is_hidden_while_paper_is_closed(api):
    client, factory = api
    attempt_id = start(client).json()["attempt_id"]
    client.post(url(attempt_id, "/submit"), json={}, headers=auth(STUDENT))
    with factory.begin() as db:
        db.add(Exam(id=10, paper_id=PAPER, created_by=TEACHER, status="draft", created_at=NOW))
    response = client.get(url(attempt_id), headers=auth(STUDENT))
    assert response.status_code == 410 and "correct" not in response.text
    assert stored(factory, attempt_id).status == "submitted"


def test_withdrawn_student_is_blocked(api):
    client, factory = api
    attempt_id = start(client).json()["attempt_id"]
    with factory.begin() as db:
        db.get(Student, STUDENT).withdrawn_at = NOW
    assert client.get(url(attempt_id), headers=auth(STUDENT)).status_code == 410
    assert stored(factory, attempt_id).status == "cancelled"


def test_finished_attempt_cannot_be_graded_or_saved_again_at_sql_level(api):
    # Hai yêu cầu nộp cùng đọc thấy "đang làm": câu UPDATE có điều kiện phải chặn lần chốt thứ hai.
    client, factory = api
    attempt_id = start(client).json()["attempt_id"]
    client.post(url(attempt_id, "/submit"), json={"answers": {"q1": "B"}, "version": 0}, headers=auth(STUDENT))
    with factory.begin() as db:
        repo = StudentPracticeRepository(db)
        assert repo.finish(attempt_id, STUDENT, 1, status="auto_submitted", correct_count=0) == 0
        assert repo.save_answers(attempt_id, STUDENT, 1, {"q1": "A"}, NOW) == 0
    attempt = stored(factory, attempt_id)
    assert (attempt.status, attempt.correct_count, attempt.answers) == ("submitted", 1, {"q1": "B"})


def test_save_after_deadline_is_refused_at_sql_level(api):
    # Lượt vừa hết giờ giữa lúc đọc và lúc ghi: câu UPDATE tự từ chối.
    client, factory = api
    body = start(client).json()
    with factory.begin() as db:
        repo = StudentPracticeRepository(db)
        deadline = NOW + timedelta(minutes=45)
        assert repo.save_answers(body["attempt_id"], STUDENT, 0, {"q1": "A"}, deadline + timedelta(seconds=1)) == 0
        assert repo.save_answers(body["attempt_id"], OTHER, 0, {"q1": "A"}, NOW) == 0
        assert repo.save_answers(body["attempt_id"], STUDENT, 0, {"q1": "A"}, deadline) == 1


def close_paper(factory, paper_id=PAPER):
    with factory.begin() as db:
        db.add(Exam(paper_id=paper_id, created_by=TEACHER, status="draft", created_at=NOW))


@pytest.mark.parametrize("after_deadline, late", [(timedelta(minutes=-1), False), (timedelta(0), False), (timedelta(seconds=5), False), (timedelta(seconds=6), True), (timedelta(seconds=20), True)])
def test_submit_in_grace_is_accepted_but_marked_late(api, after_deadline, late):
    client, _ = api
    attempt_id = start(client).json()["attempt_id"]
    Clock.now = NOW + timedelta(minutes=45) + after_deadline
    body = client.post(url(attempt_id, "/submit"), json={"answers": {"q1": "B"}, "version": 0}, headers=auth(STUDENT)).json()
    assert body["status"] == "submitted" and body["late"] is late and body["answers"] == {"q1": "B"}
    assert client.get(url(attempt_id), headers=auth(STUDENT)).json()["late"] is late


def test_auto_submitted_at_deadline_is_not_late(api):
    client, _ = api
    attempt_id = start(client).json()["attempt_id"]
    Clock.now = NOW + timedelta(minutes=46)
    body = client.post(url(attempt_id, "/submit"), json={"answers": {"q1": "B"}, "version": 0}, headers=auth(STUDENT)).json()
    # Quá ân hạn: bài gửi kèm bị bỏ, chấm bản đã lưu (rỗng). Mốc nộp là giờ hết hạn nên không tính muộn.
    assert body["status"] == "auto_submitted" and body["late"] is False and body["answers"] == {}
    assert body["submitted_at"] == body["deadline_at"]


def test_save_grace_is_30_seconds(api):
    client, _ = api
    attempt_id = start(client).json()["attempt_id"]
    save = lambda version: client.put(url(attempt_id, "/answers"), json={"answers": {"q1": "A"}, "version": version},  # noqa: E731
                                      headers=auth(STUDENT))
    Clock.now = NOW + timedelta(minutes=45, seconds=10)
    assert save(0).status_code == 200
    Clock.now = NOW + timedelta(minutes=45, seconds=31)
    assert save(1).status_code == 410


def test_reading_an_expired_attempt_finalizes_it(api):
    client, factory = api
    attempt_id = start(client).json()["attempt_id"]
    Clock.now = NOW + timedelta(hours=2)
    body = client.get(url(attempt_id), headers=auth(STUDENT)).json()
    assert body["status"] == "auto_submitted" and body["result"]["correct_count"] == 0
    assert body["result"]["questions"]["q1"] == {"status": "blank"}


def test_start_after_expiry_finalizes_old_attempt_and_opens_new_one(api):
    client, factory = api
    old = start(client).json()["attempt_id"]
    Clock.now = NOW + timedelta(hours=2)
    new = start(client).json()
    assert new["attempt_id"] != old and new["status"] == "in_progress"
    assert stored(factory, old).status == "auto_submitted"


def test_expired_attempt_on_closed_paper_is_kept_but_hidden(api):
    # Đã chốt: hết giờ thì chấm bài đã lưu dù đề vừa đóng; kết quả bị ẩn (410) tới khi đề mở lại.
    client, factory = api
    attempt_id = start(client).json()["attempt_id"]
    client.put(url(attempt_id, "/answers"), json={"answers": {"q1": "B"}, "version": 0}, headers=auth(STUDENT))
    close_paper(factory)
    Clock.now = NOW + timedelta(hours=2)
    assert client.get(url(attempt_id), headers=auth(STUDENT)).status_code == 410
    attempt = stored(factory, attempt_id)
    assert attempt.status == "auto_submitted" and attempt.correct_count == 1


def test_closing_one_paper_does_not_cancel_attempts_on_other_papers(api):
    client, factory = api
    first = start(client).json()["attempt_id"]
    other = start(client, paper_id=DOCX_PAPER).json()["attempt_id"]
    close_paper(factory)
    assert client.get(url(first), headers=auth(STUDENT)).status_code == 410
    assert stored(factory, first).status == "cancelled"
    assert stored(factory, other).status == "in_progress"


def test_paper_image_requires_owner_and_open_paper(api):
    client, factory = api
    body = start(client, paper_id=DOCX_PAPER).json()
    attempt_id = body["attempt_id"]
    assert body["paper"]["sections"][0]["questions"][0]["content"]["stem"][0]["ref"] == IMAGE
    image = lambda uid: client.get(url(attempt_id, "/paper-image"), params={"reference": IMAGE}, headers=auth(uid))  # noqa: E731
    assert image(STUDENT).content == PNG
    assert image(OTHER).status_code == 404
    assert client.get(url(attempt_id, "/paper-image"), params={"reference": "word/media/khac.png"},
                      headers=auth(STUDENT)).status_code == 404
    close_paper(factory, DOCX_PAPER)
    assert image(STUDENT).status_code == 410
    assert stored(factory, attempt_id).status == "cancelled"


def test_files_of_a_cancelled_attempt_stay_closed_while_paper_is_closed(api):
    client, factory = api
    attempt_id = start(client).json()["attempt_id"]
    close_paper(factory)
    assert client.get(url(attempt_id), headers=auth(STUDENT)).status_code == 410
    assert client.get(url(attempt_id, "/paper-file"), headers=auth(STUDENT)).status_code == 410


def test_first_response_times_match_stored_seconds(api, monkeypatch):
    client, factory = api
    Clock.now = NOW.replace(microsecond=654321)
    body = start(client).json()
    attempt = stored(factory, body["attempt_id"])
    assert body["started_at"] == "2027-03-10T09:00:00+07:00" and attempt.started_at == NOW
    assert body["deadline_at"] == "2027-03-10T09:45:00+07:00" and attempt.deadline_at == NOW + timedelta(minutes=45)
    # Còn server_now giữ phần lẻ giây để đồng hồ của em không chậm.
    assert body["server_now"] == "2027-03-10T09:00:00.654321+07:00"
    saved = client.put(url(body["attempt_id"], "/answers"), json={"answers": {"q1": "B"}, "version": 0}, headers=auth(STUDENT)).json()
    assert saved["server_now"] == "2027-03-10T09:00:00.654321+07:00"
    Clock.now = NOW.replace(second=30, microsecond=250000)
    submitted = client.post(url(body["attempt_id"], "/submit"), json={}, headers=auth(STUDENT)).json()
    assert submitted["server_now"] == "2027-03-10T09:00:30.250000+07:00"
    assert submitted["submitted_at"] == "2027-03-10T09:00:30+07:00" and stored(factory, body["attempt_id"]).submitted_at == NOW.replace(second=30)

def test_personal_paper_is_private_reusable_and_removable(api):
    from uuid import uuid4

    client, _ = api
    papers = "/student/practice/papers"
    body = {"title": "Đề riêng", "client_key": str(uuid4()), "sections": [{"questions": [
        {"number": 1, "type": "short_answer", "answer": "4",
         "content": {"stem": [{"kind": "text", "text": "2+2", "latex": "", "ref": "", "needs_conversion": False}], "options": {}}}
    ]}]}
    headers = auth(STUDENT)
    assert client.post(papers, json={**body, "source_file_id": 1}, headers=headers).status_code == 404
    saved = client.post(papers, json=body, headers=headers)
    assert saved.status_code == 201, saved.text
    paper_id = saved.json()["paper_id"]
    assert client.post(papers, json=body, headers=headers).json() == saved.json()
    assert any(p.get("owner") == "student" for p in client.get(papers, headers=headers).json()["papers"])
    assert start(client, OTHER, paper_id).status_code == 404
    assert start(client, STUDENT, paper_id).status_code == 422
    path = f"{papers}/{paper_id}"
    state = client.post(path + "/attempts?duration=17", headers=headers).json()
    assert state["personal"] and state["duration_minutes"] == 17
    attempt = url(state["attempt_id"])
    assert client.post(attempt + "/submit", json={"answers": {"1.1": "4"}, "version": 0},
                       headers=headers).json()["result"]["correct_count"] == 1
    assert client.delete(path, headers=auth(OTHER)).status_code == 404
    assert client.delete(path, headers=headers).status_code == 204
    assert client.get(attempt, headers=headers).status_code == 410
    assert client.get("/student/practice/history", headers=headers).json()[0]["available"] is False


def test_bank_answers_are_private_and_do_not_change_original_paper(api):
    from uuid import uuid4

    client, factory = api
    path = "/student/practice/questions"
    headers = auth(STUDENT)
    q1 = f"{path}/{PAPER}/q1"
    bank = client.get(path, headers=headers).json()
    assert len(bank) == 4 and all("answer" not in q["question"] for q in bank)
    assert client.get(path, headers=auth(GRADE_11_STUDENT)).json() == []
    attempt = start(client).json()["attempt_id"]
    client.post(url(attempt, "/submit"), json={"version": 0, "answers": {"q1": "A"}}, headers=headers)
    assert next(q for q in client.get(path, headers=headers).json() if q["question"]["id"] == "q1")["status"] == "incorrect"
    action = {"client_key": str(uuid4()), "action": "answer", "answer": "B"}
    for _ in range(2):
        assert client.post(q1, json=action, headers=headers).json()["status"] == "correct"
    client.post(q1, json={"client_key": str(uuid4()), "action": "tag", "chapter": "C", "topic": "T"}, headers=headers)
    summary, = client.get("/student/practice/question-summary", headers=headers).json()
    assert summary["checks"] == [[0, False], [0, True]] and summary["topic"] == "T"
    assert "question" not in summary
    client.post(q1, json={"client_key": str(uuid4()), "action": "remove"}, headers=headers)
    assert len(client.get(path, headers=headers).json()) == 3
    assert len(client.get(path, headers=auth(OTHER)).json()) == 4
    assert start(client).json()["question_count"] == 3
    close_paper(factory)
    assert client.post(q1, json=action, headers=headers).status_code == 404
    assert client.get(f"{path}/{PAPER}/file", headers=headers).status_code == 404


def test_missing_personal_key_rechecks_latest_and_duplicate_survives_removal(api):
    from uuid import uuid4

    client, _ = api
    path = "/student/practice"
    headers = auth(STUDENT)
    block = {"kind": "text", "text": "1+2", "ref": "", "latex": "", "needs_conversion": False}
    question = {"type": "short_answer", "number": 1, "content": {"stem": [block], "options": {}}}

    def create():
        body = {"title": "Số học", "client_key": str(uuid4()), "sections": [{"questions": [question]}]}
        return client.post(path + "/papers", headers=headers, json=body).json()["paper_id"]

    def personal_questions():
        return [q for q in client.get(path + "/questions", headers=headers).json() if q["owner"] == "student"]

    create()
    pid = create()
    item, = personal_questions()
    assert item["paper_id"] == pid
    attempt = client.post(f"{path}/papers/{pid}/attempts?duration=12", headers=headers).json()
    attempt_path = url(attempt["attempt_id"])
    client.post(attempt_path + "/submit", headers=headers, json={"answers": {"1.1": "3"}, "version": 0})
    assert personal_questions()[0]["status"] == "pending"
    key = {"action": "key", "answer": "3", "client_key": str(uuid4())}
    action = f"{path}/questions/{pid}/1.1"
    assert client.post(action, headers=auth(OTHER), json=key).status_code == 404
    assert client.post(f"{path}/questions/{PAPER}/q1", headers=headers, json=key).status_code == 404
    assert client.post(action, headers=headers, json=key).status_code == 200
    assert client.get(attempt_path, headers=headers).json()["result"]["correct_count"] == 1
    assert client.delete(f"{path}/papers/{pid}", headers=headers).status_code == 204
    assert personal_questions()[0]["status"] == "correct"


def test_student_edits_own_answer_key_and_every_finished_attempt_is_regraded(api):
    from uuid import uuid4

    client, _ = api
    path = "/student/practice"
    headers = auth(STUDENT)
    block = {"kind": "text", "text": "1+2", "ref": "", "latex": "", "needs_conversion": False}
    question = {"type": "short_answer", "number": 1, "content": {"stem": [block], "options": {}}}
    body = {"title": "Số học", "client_key": str(uuid4()), "sections": [{"questions": [question]}]}
    pid = client.post(path + "/papers", headers=headers, json=body).json()["paper_id"]
    attempts = []
    for answer in ("3", "4"):
        attempt = client.post(f"{path}/papers/{pid}/attempts?duration=12", headers=headers).json()
        attempts.append(url(attempt["attempt_id"]))
        client.post(attempts[-1] + "/submit", headers=headers, json={"answers": {"1.1": answer}, "version": 0})
    edit = f"{path}/papers/{pid}/answer-key/1.1"

    def scores():
        return [client.get(a, headers=headers).json()["result"]["correct_count"] for a in attempts]

    assert client.put(edit, headers=auth(OTHER), json={"previous": None, "answer": "3"}).status_code == 404
    assert client.put(f"{path}/papers/{PAPER}/answer-key/q1", headers=headers,
                      json={"previous": None, "answer": "A"}).status_code == 404
    assert client.put(f"{path}/papers/{pid}/answer-key/9.9", headers=headers,
                      json={"previous": None, "answer": "3"}).status_code == 404
    assert client.put(edit, headers=headers, json={"previous": None, "answer": "x" * 51}).status_code == 422
    assert client.put(edit, headers=headers, json={"previous": None, "answer": "3"}).status_code == 200
    assert scores() == [1, 0]
    # Đáp án trong tệp sai: em sửa thành 4, mọi lượt đã nộp chấm lại.
    assert client.put(edit, headers=headers, json={"previous": "3", "answer": "4"}).json() == {"correct": "4"}
    assert scores() == [0, 1]
    # Gửi lại đúng yêu cầu vừa lưu vẫn thành công; máy khác giữ bản cũ thì bị từ chối.
    assert client.put(edit, headers=headers, json={"previous": "3", "answer": "4"}).status_code == 200
    stale = client.put(edit, headers=headers, json={"previous": "3", "answer": "5"})
    assert stale.status_code == 409 and stale.json()["detail"]["code"] == "answer_key_conflict"
    assert scores() == [0, 1]


def test_no_school_term_calendar(api):
    client, _ = api
    assert client.get("/student/practice/calendar", headers=auth(STUDENT)).status_code == 404
    assert client.get("/teacher/practice/calendar", headers=auth(TEACHER)).status_code == 404
    assert client.put("/teacher/practice/calendar", headers=auth(TEACHER), json={}).status_code == 404


def test_composed_paper_uses_latest_key_for_open_attempt_and_keeps_finished_result(api):
    client, factory = api
    teacher, student = auth(TEACHER), auth(STUDENT)
    qid = str(uuid4())
    question = {"grade": "12", "topic": "Hàm số", "level": "Vận dụng cao",
                "content": "Tính 2+2.", "answer": "3", "version": 0}
    assert client.put(f"/teacher/questions/{qid}", headers=teacher, json=question).status_code == 200
    payload = {"title": "Ôn tập", "client_key": str(uuid4()), "questions": [{"id": qid, "version": 1}]}
    response = client.post("/teacher/questions/papers", headers=teacher, json=payload)
    assert response.status_code == 201, response.text
    pid = response.json()["paper_id"]
    path = f"/teacher/exams/papers/{pid}"
    paper = client.get(path, headers=teacher).json()
    assert paper["kind"] == "structured" and not paper.get("source_file_id")
    assert start(client, paper_id=pid).status_code == 404
    tags = client.get(path + "/topics", headers=teacher).json()
    update = {"previous_topics": tags["topics"], "topics": tags["topics"], "previous_practice": tags["practice"],
              "practice": {**tags["practice"], "grade": 12}}
    assert client.put(path + "/topics", headers=teacher, json=update).status_code == 204
    assert start(client, uid=GRADE_11_STUDENT, paper_id=pid).status_code == 404
    attempt = client.post(f"/student/practice/papers/{pid}/attempts?duration=30", headers=student).json()
    aid = attempt["attempt_id"]
    assert not attempt["paper"]["has_file"]
    assert client.put(url(aid, "/answers"), headers=student,
                      json={"version": 0, "answers": {"1.1": "4"}}).status_code == 200
    changed = client.put(path + "/answers", headers=teacher,
                         json={"version": paper["version"], "answers": {"1.1": "4"}})
    assert changed.status_code == 200, changed.text
    resumed = start(client, paper_id=pid).json()
    assert resumed["attempt_id"] == aid and resumed["answers"] == {"1.1": "4"}
    submit = lambda: client.post(url(aid, "/submit"), headers=student, json={"version": 1})
    assert submit().status_code == 200
    result = stored(factory, aid)
    assert result.correct_count == 1 and result.results["correct_answers"]["1.1"] == "4"
    assert client.put(path + "/answers", headers=teacher, json={
        "version": changed.json()["version"], "answers": {"1.1": "5"}}).status_code == 200
    assert submit().status_code == 200
    assert stored(factory, aid).results == result.results


def test_edit_saved_collection_keeps_finished_results(api):
    # Lát 3.5: sửa đề ghép lưu thành đề mới, gỡ bản cũ; lịch sử đã luyện giữ nguyên.
    client, _ = api
    headers = auth(STUDENT)
    base = "/student/practice"
    url = base + "/collections"
    body = {"id": str(uuid4()), "title": "Ôn tập", "questions": [[PAPER, "q1"]]}
    assert client.post(url, headers=headers, json=body).status_code == 204
    draw = {"key": str(uuid4()), "collection_id": body["id"], "questions": body["questions"]}
    assert client.post(base + "/random/current", headers=headers, json=draw).status_code == 200
    payload = {"client_key": str(uuid4()), "action": "answer", "answer": "B",
               "random_set": {"key": draw["key"], "total": 1, "index": 0, "elapsed": 10}}
    assert client.post(f"{base}/questions/{PAPER}/q1", headers=headers, json=payload).json()["status"] == "correct"
    history = client.get(base + "/history", headers=headers).json()

    def saved():
        return [(c["title"], c["questions"]) for c in client.get(base + "/papers", headers=headers).json().get("collections", [])]
    replacement = {"id": str(uuid4()), "title": "Ôn tập (sửa)", "questions": [[DOCX_PAPER, "d1"], [PAPER, "q1"]]}
    path = url + "/" + body["id"]
    assert client.put(path, headers=auth(OTHER), json={"replacement": replacement}).status_code == 404
    assert client.put(path, headers=headers, json={"replacement": {**replacement, "id": body["id"]}}).status_code == 422
    for _ in range(2):  # Gửi lại cùng yêu cầu nhận kết quả cũ.
        assert client.put(path, headers=headers, json={"replacement": replacement}).status_code == 204
    assert saved() == [("Ôn tập (sửa)", [[DOCX_PAPER, "d1"], [PAPER, "q1"]])]
    assert client.get(base + "/history", headers=headers).json() == history
    other = {"replacement": {**replacement, "id": str(uuid4())}}
    assert client.put(path, headers=headers, json=other).status_code == 404
    assert client.post(base + "/random/current", headers=headers, json={**draw, "key": str(uuid4())}).status_code == 422
