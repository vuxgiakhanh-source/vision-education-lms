"""Thang điểm cô tự đặt cho đề qua HTTP (SQLite), kèm ca lưu song song và phát hành chen ngang trên MySQL."""

import os
import threading
import uuid
from datetime import timedelta
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, delete, func, select
from sqlalchemy.orm import Session, sessionmaker

from app.core.clock import center_local_now
from app.core.config import settings
from app.core.enums.user_role import UserRole
from app.core.security import create_access_token
from app.database.database import get_session_factory
from app.main import app
from app.models.exam import Exam, ExamParticipant
from app.models.exam_attempt import ExamAttempt
from app.models.exam_paper import ExamAnswerKey, ExamPaper
from app.models.student import Student
from app.models.user import User
from app.modules.exams.teacher.papers.exceptions import PaperConflictError

KEY = {
    "1.1": {"type": "multiple_choice", "correct": "B"},
    "1.2": {"type": "multiple_choice", "correct": "D"},
    "2.1": {"type": "true_false", "correct": {"a": True, "b": False, "c": True, "d": False}},
    "3.1": {"type": "short_answer", "correct": "3,5"},
}
# 0,125 + 0,125 + 4,75 + 5 = 10. Đúng 1.1, sai 1.2, đúng hết phần còn lại: 9,875 làm tròn thành 9,88.
SCALE = {"total": "10", "sections": [
    {"points": "0.25", "weights": {"1.1": "1", "1.2": "1"}},
    {"points": "4.75", "weights": {"2.1": "1"}, "true_false": {"mode": "equal"}},
    {"points": "5", "weights": {"3.1": "1"}},
]}


def authorization(user_id: int = 1) -> dict[str, str]:
    return {"Authorization": f"Bearer {create_access_token({'id': user_id}, timedelta(minutes=5))}"}


def paper_body() -> dict:
    return {
        "client_key": str(uuid.uuid4()),
        "title": "Đề kiểm tra",
        "sections": [
            {"title": "PHẦN I", "questions": [
                {"number": 1, "type": "multiple_choice", "answer": "B"},
                {"number": 2, "type": "multiple_choice", "answer": "D"},
            ]},
            {"title": "PHẦN II", "questions": [
                {"number": 1, "type": "true_false", "answer": {"a": True, "b": False, "c": True, "d": False}},
            ]},
            {"title": "PHẦN III", "questions": [{"number": 1, "type": "short_answer", "answer": "3,5"}]},
        ],
    }


@pytest.fixture
def scoring_api(monkeypatch, sqlite_engine):
    session_factory = sessionmaker(bind=sqlite_engine)
    with session_factory.begin() as db:
        for user_id, role in ((1, UserRole.TEACHER), (2, UserRole.TEACHER), (3, UserRole.STUDENT)):
            db.add(User(id=user_id, full_name=f"User {user_id}", phone_number=str(user_id), hashed_password="x",
                        role=role, is_active=True, must_change_password=False))
    monkeypatch.setitem(app.dependency_overrides, get_session_factory, lambda: session_factory)
    with TestClient(app) as client:
        paper_id = client.post("/teacher/exams/papers", headers=authorization(), json=paper_body()).json()["paper_id"]
        yield client, session_factory, paper_id


def add_published_exam(
    session_factory, paper_id: int, *, opens_in: timedelta, attempt: bool = False, status: str = "published"
) -> int:
    """Kỳ thi đã phát hành (hoặc `status` khác) dùng đề; `attempt` thêm một lượt đang làm của học sinh 3."""
    now = center_local_now().replace(microsecond=0)
    with session_factory.begin() as db:
        db.get(ExamPaper, paper_id).status = "locked"
        exam = Exam(created_by=1, title="Thi", paper_id=paper_id, opens_at=now + opens_in,
                    closes_at=now + opens_in + timedelta(hours=2), duration_minutes=90, status=status,
                    version=2, created_at=now)
        db.add(exam)
        db.flush()
        from app.modules.exams.teacher.papers.repository import PaperRepository
        PaperRepository(db).freeze_key(exam.id, db.get(ExamAnswerKey, paper_id))
        if attempt:
            db.add(ExamAttempt(exam_id=exam.id, student_id=3, attempt_no=1, started_at=now,
                               deadline_at=now + timedelta(minutes=90), status="in_progress", answers={},
                               answers_version=0, write_epoch=1))
        return exam.id


def put_scale(client, paper_id: int, version: int, scoring=SCALE, user_id: int = 1):
    return client.put(f"/teacher/exams/papers/{paper_id}/scoring", headers=authorization(user_id),
                      json={"version": version, "scoring": scoring})


def test_old_client_weights_and_ladders_are_dropped_on_create_and_update(scoring_api):
    """Giao diện cũ còn gửi trọng số khác nhau và bậc thang câu 3 ý: vẫn lưu được, nhưng lưu trọng số "1" và chỉ
    giữ cách chấm, để mọi câu trong phần bằng nhau và câu khác 4 ý chia đều theo ý."""
    client, session_factory, _ = scoring_api
    body = paper_body()
    body["sections"][1]["questions"] = [{"number": 1, "type": "true_false", "statements": ["a", "b", "c"],
                                         "answer": {"a": True, "b": True, "c": False}}]
    sections = [*SCALE["sections"]]
    sections[0] = {**sections[0], "weights": {"1.1": "1", "1.2": "3"}}
    sections[1] = {**sections[1], "true_false": {"mode": "thpt", "ladders": {"3": ["0", "0.2", "0.5", "1"]}}}
    body["scoring"] = {**SCALE, "sections": sections}
    created = client.post("/teacher/exams/papers", headers=authorization(), json=body)
    assert created.status_code == 201, created.text
    paper_id = created.json()["paper_id"]
    expected = [
        {"points": "0.25", "weights": {"1.1": "1", "1.2": "1"}},
        {"points": "4.75", "weights": {"2.1": "1"}, "true_false": {"mode": "thpt"}},
        {"points": "5", "weights": {"3.1": "1"}},
    ]
    current = client.get(f"/teacher/exams/papers/{paper_id}/scoring", headers=authorization()).json()
    assert [{k: v for k, v in item.items() if v is not None} for item in current["scoring"]["sections"]] == expected

    # Bậc thang giảm dần trước đây bị từ chối 422; nay bị bỏ qua như mọi bậc thang gửi lên.
    sections[1] = {**sections[1], "true_false": {"mode": "thpt", "ladders": {"3": ["0", "0.2", "0.1", "1"]}}}
    updated = put_scale(client, paper_id, current["version"], body["scoring"])
    assert updated.status_code == 200, updated.text
    with session_factory() as db:
        assert db.get(ExamAnswerKey, paper_id).scoring["sections"] == expected


def test_legacy_paper_gets_a_suggested_scale_then_saves_a_custom_one(scoring_api):
    client, session_factory, paper_id = scoring_api
    current = client.get(f"/teacher/exams/papers/{paper_id}/scoring", headers=authorization()).json()
    assert (current["custom"], current["editable"], current["exam_count"]) == (False, True, 0)
    assert current["scoring"]["total"] == "2"  # 2 × 0,25 + 1 + 0,5 như thang cũ

    saved = put_scale(client, paper_id, current["version"])
    assert saved.status_code == 200
    assert saved.json()["custom"] is True and saved.json()["version"] == current["version"] + 1
    again = client.get(f"/teacher/exams/papers/{paper_id}/scoring", headers=authorization()).json()
    assert again["scoring"]["total"] == "10" and again["scoring"]["sections"][1]["true_false"]["mode"] == "equal"
    with session_factory() as db:
        key = db.get(ExamAnswerKey, paper_id)
        assert key.scoring["total"] == "10" and key.version == 2
        assert key.key == KEY  # đổi thang không đụng đáp án


def test_published_exam_that_has_not_opened_still_allows_changes(scoring_api):
    client, session_factory, paper_id = scoring_api
    add_published_exam(session_factory, paper_id, opens_in=timedelta(days=1))
    current = client.get(f"/teacher/exams/papers/{paper_id}/scoring", headers=authorization()).json()
    assert (current["editable"], current["exam_count"]) == (True, 1)
    assert put_scale(client, paper_id, current["version"]).status_code == 200


@pytest.mark.parametrize(
    "exams",
    [
        [{"opens_in": timedelta(minutes=-1)}],  # phòng đã mở
        [{"opens_in": timedelta(days=1), "attempt": True}],  # đã có bài làm
        [{"opens_in": timedelta(days=1)}, {"opens_in": timedelta(0)}],  # dùng lại đề, một kỳ đã mở
    ],
)
def test_scale_is_locked_once_an_exam_using_the_paper_opens_or_has_attempts(scoring_api, exams):
    client, session_factory, paper_id = scoring_api
    for exam in exams:
        add_published_exam(session_factory, paper_id, **exam)
    current = client.get(f"/teacher/exams/papers/{paper_id}/scoring", headers=authorization()).json()
    assert current["editable"] is False and current["blocked_reason"]
    assert put_scale(client, paper_id, current["version"]).status_code == 409
    with session_factory() as db:
        assert "total" not in db.get(ExamAnswerKey, paper_id).scoring


def test_cancelled_exam_with_attempts_still_locks_the_scale(scoring_api):
    """Bài của kỳ đã hủy vẫn được chấm lại (quét chốt, nhận bài nộp muộn) nên không được trộn hai thang."""
    client, session_factory, paper_id = scoring_api
    add_published_exam(session_factory, paper_id, opens_in=timedelta(minutes=-5), status="cancelled")
    current = client.get(f"/teacher/exams/papers/{paper_id}/scoring", headers=authorization()).json()
    assert (current["editable"], current["exam_count"]) == (True, 0)  # kỳ đã hủy chưa ai làm: không chặn

    add_published_exam(session_factory, paper_id, opens_in=timedelta(minutes=-5), attempt=True, status="cancelled")
    current = client.get(f"/teacher/exams/papers/{paper_id}/scoring", headers=authorization()).json()
    assert (current["editable"], current["exam_count"]) == (False, 0)
    assert put_scale(client, paper_id, current["version"]).status_code == 409


def test_saved_scale_is_stored_in_plain_form(scoring_api):
    client, session_factory, paper_id = scoring_api
    messy = {"total": "1E+1", "sections": [
        {"points": "0.250", "weights": {"1.1": "1.0", "1.2": "1"}, "true_false": {"mode": "equal"}},
        {"points": "4.75", "weights": {"2.1": "1"}, "true_false": {"mode": "equal"}},
        {"points": "5.00", "weights": {"3.1": "1"}},
    ]}
    saved = put_scale(client, paper_id, 1, scoring=messy)
    assert saved.status_code == 200
    with session_factory() as db:
        stored = db.get(ExamAnswerKey, paper_id).scoring
    assert stored == {"total": "10", "sections": [
        {"points": "0.25", "weights": {"1.1": "1", "1.2": "1"}},
        {"points": "4.75", "weights": {"2.1": "1"}, "true_false": {"mode": "equal"}},
        {"points": "5", "weights": {"3.1": "1"}},
    ]}
    assert saved.json()["scoring"]["total"] == "10"


def test_scoring_permissions_version_and_validation(scoring_api):
    client, session_factory, paper_id = scoring_api
    assert client.get(f"/teacher/exams/papers/{paper_id}/scoring", headers=authorization(2)).status_code == 404
    assert put_scale(client, paper_id, 1, user_id=2).status_code == 404
    assert put_scale(client, paper_id, 1, user_id=3).status_code == 403
    assert put_scale(client, paper_id, 99).status_code == 409

    wrong_total = {**SCALE, "total": "9"}
    rejected = put_scale(client, paper_id, 1, scoring=wrong_total)
    assert rejected.status_code == 422
    assert rejected.json()["detail"]["problems"] == ["Tổng điểm các phần là 10, phải bằng tổng điểm 9."]
    with session_factory() as db:
        assert "total" not in db.get(ExamAnswerKey, paper_id).scoring
        assert db.get(ExamPaper, paper_id).version == 1


def test_scale_sent_with_a_new_paper_is_stored_in_the_same_request(scoring_api):
    client, _, _ = scoring_api
    messy = {**SCALE, "total": "1E+1", "sections": [{**SCALE["sections"][0], "points": "0.250"}, *SCALE["sections"][1:]]}
    created = client.post("/teacher/exams/papers", headers=authorization(), json={**paper_body(), "scoring": messy})
    assert created.status_code == 201
    current = client.get(f"/teacher/exams/papers/{created.json()['paper_id']}/scoring", headers=authorization()).json()
    assert (current["custom"], current["version"]) == (True, 1)
    assert (current["scoring"]["total"], current["scoring"]["sections"][0]["points"]) == ("10", "0.25")


def test_invalid_scale_on_a_new_paper_creates_nothing(scoring_api):
    client, session_factory, _ = scoring_api
    rejected = client.post("/teacher/exams/papers", headers=authorization(),
                           json={**paper_body(), "scoring": {**SCALE, "total": "9"}})
    assert rejected.status_code == 422
    assert rejected.json()["detail"]["problems"] == ["Tổng điểm các phần là 10, phải bằng tổng điểm 9."]
    with session_factory() as db:
        assert db.scalar(select(func.count()).select_from(ExamPaper)) == 1  # chỉ còn đề của fixture
        assert db.scalar(select(func.count()).select_from(ExamAnswerKey)) == 1


@pytest.mark.parametrize("saved_with", ["create", "update"])
def test_submission_is_graded_with_the_custom_scale(scoring_api, saved_with):
    from app.modules.exams.attempts.repository import AttemptRepository
    from app.modules.exams.attempts.service import AttemptService

    client, session_factory, paper_id = scoring_api
    if saved_with == "create":
        created = client.post("/teacher/exams/papers", headers=authorization(), json={**paper_body(), "scoring": SCALE})
        paper_id = created.json()["paper_id"]
    else:
        assert put_scale(client, paper_id, 1).status_code == 200
    exam_id = add_published_exam(session_factory, paper_id, opens_in=timedelta(minutes=-5), attempt=True)
    answers = {"1.1": "B", "1.2": "A", "2.1": KEY["2.1"]["correct"], "3.1": "3.5"}
    with session_factory() as db:
        attempt_id = db.scalar(select(ExamAttempt.id).where(ExamAttempt.exam_id == exam_id))
        result = AttemptService(AttemptRepository(db)).submit(attempt_id, 3, epoch=1, answers=answers, request_id="r1")
    assert (result.score, result.max_score) == (Decimal("9.88"), Decimal("10"))
    with session_factory() as db:
        attempt = db.get(ExamAttempt, attempt_id)
        assert (attempt.score, attempt.max_score) == (Decimal("9.88"), Decimal("10"))


# ----- MySQL -----
def seed_mysql(factory, tag: int) -> dict[str, int]:
    """Giáo viên, học sinh và đề đủ đáp án; id lớn theo `tag` để không đụng dữ liệu khác."""
    ids = {"teacher": 9_300_000 + tag, "student": 9_400_000 + tag, "paper": 9_500_000 + tag}
    now = center_local_now().replace(microsecond=0)
    question = {"id": "1.1", "number": 1, "type": "multiple_choice", "options": ["A", "B", "C", "D"]}
    structure = {"sections": [{"title": "", "questions": [question]}]}
    with factory.begin() as db:
        db.add(User(id=ids["teacher"], full_name="gv", phone_number=f"t{tag}", hashed_password="x", role=UserRole.TEACHER,
                    is_active=True, must_change_password=False))
        db.add(User(id=ids["student"], full_name="hs", phone_number=f"s{tag}", hashed_password="x", role=UserRole.STUDENT,
                    is_active=True, must_change_password=False))
        db.flush()
        db.add(Student(user_id=ids["student"], grade=12))
        db.add(ExamPaper(id=ids["paper"], created_by=ids["teacher"], title="Đề", kind="structured", structure=structure,
                         structure_hash="0" * 64, created_at=now, visibility="private", version=1))
        db.flush()
        db.add(ExamAnswerKey(paper_id=ids["paper"], key={"1.1": {"type": "multiple_choice", "correct": "B"}},
                             scoring={}, version=1))
    return ids


def cleanup_mysql(factory, ids: dict[str, int]) -> None:
    with factory.begin() as db:
        exam_ids = list(db.scalars(select(Exam.id).where(Exam.paper_id == ids["paper"])))
        db.execute(delete(ExamParticipant).where(ExamParticipant.exam_id.in_(exam_ids)))
        db.execute(delete(Exam).where(Exam.id.in_(exam_ids)))
        db.execute(delete(ExamAnswerKey).where(ExamAnswerKey.paper_id == ids["paper"]))
        db.execute(delete(ExamPaper).where(ExamPaper.id == ids["paper"]))
        db.execute(delete(Student).where(Student.user_id == ids["student"]))
        db.execute(delete(User).where(User.id.in_([ids["teacher"], ids["student"]])))


MYSQL_SCALE = {"total": "10", "sections": [{"points": "10", "weights": {"1.1": "1"}}]}


@pytest.mark.skipif(os.getenv("SCHEDULE_MYSQL_TESTS") != "1", reason="cần MySQL đã chạy alembic upgrade head")
def test_parallel_saves_of_one_version_keep_one_on_mysql():
    from app.modules.exams.attempts.repository import AttemptRepository
    from app.modules.exams.attempts.service import AttemptService
    from app.modules.exams.teacher.papers.repository import PaperRepository
    from app.modules.exams.teacher.papers.schemas import UpdatePaperScoringRequest
    from app.modules.exams.teacher.papers.service import PaperService

    engine = create_engine(settings.database_url, pool_size=10)
    factory = sessionmaker(bind=engine)
    ids = seed_mysql(factory, uuid.uuid4().int % 10**6)
    request = UpdatePaperScoringRequest.model_validate({"version": 1, "scoring": MYSQL_SCALE})
    barrier = threading.Barrier(4)
    results: list = []

    def worker():
        with Session(engine) as db:
            barrier.wait(timeout=30)
            try:
                saved = PaperService(PaperRepository(db), AttemptService(AttemptRepository(db))).update_scoring(ids["teacher"], ids["paper"], request)
                results.append(saved.version)
            except Exception as exc:  # noqa: BLE001
                results.append(exc)

    threads = [threading.Thread(target=worker) for _ in range(4)]
    try:
        [t.start() for t in threads]
        [t.join(timeout=60) for t in threads]
        assert results.count(2) == 1, results
        assert sum(isinstance(r, PaperConflictError) for r in results) == 3, results
        with Session(engine) as db:
            assert db.get(ExamAnswerKey, ids["paper"]).version == 2
    finally:
        cleanup_mysql(factory, ids)
        engine.dispose()


@pytest.mark.skipif(os.getenv("SCHEDULE_MYSQL_TESTS") != "1", reason="cần MySQL đã chạy alembic upgrade head")
def test_publish_racing_a_scale_save_does_not_deadlock_on_mysql():
    """Phát hành khóa kỳ thi rồi đến đề; lưu thang chỉ khóa đề. Chạy song song nhiều lượt, cả hai đều phải xong."""
    from app.modules.exams.attempts.repository import AttemptRepository
    from app.modules.exams.attempts.service import AttemptService
    from app.modules.exams.teacher.drafts.repository import ExamDraftRepository
    from app.modules.exams.teacher.drafts.schemas import PublishExamRequest
    from app.modules.exams.teacher.drafts.service import ExamDraftService
    from app.modules.exams.teacher.papers.repository import PaperRepository
    from app.modules.exams.teacher.papers.schemas import UpdatePaperScoringRequest
    from app.modules.exams.teacher.papers.service import PaperService

    engine = create_engine(settings.database_url, pool_size=10)
    factory = sessionmaker(bind=engine)
    ids = seed_mysql(factory, uuid.uuid4().int % 10**6)
    now = center_local_now().replace(microsecond=0)
    try:
        for round_no in range(5):
            with factory.begin() as db:
                exam = Exam(created_by=ids["teacher"], title="Thi", paper_id=ids["paper"],
                            opens_at=now + timedelta(days=1), closes_at=now + timedelta(days=1, hours=2),
                            duration_minutes=90, status="draft", version=1,
                            created_at=now, audience={"class_ids": [], "student_ids": [ids["student"]]})
                db.add(exam)
                db.flush()
                exam_id = exam.id
                paper_version = db.get(ExamPaper, ids["paper"]).version
            request = UpdatePaperScoringRequest.model_validate({"version": paper_version, "scoring": MYSQL_SCALE})
            barrier = threading.Barrier(2)
            results: dict[str, object] = {}

            def publish():
                with Session(engine) as db:
                    barrier.wait(timeout=30)
                    try:
                        results["publish"] = ExamDraftService(ExamDraftRepository(db), PaperRepository(db)).publish(
                            ids["teacher"], exam_id, PublishExamRequest(version=1, bank_grade=12, bank_category="Tổng ôn")).participants
                    except Exception as exc:  # noqa: BLE001
                        results["publish"] = exc

            def save():
                with Session(engine) as db:
                    barrier.wait(timeout=30)
                    try:
                        results["save"] = PaperService(PaperRepository(db), AttemptService(AttemptRepository(db))).update_scoring(
                            ids["teacher"], ids["paper"], request).version
                    except Exception as exc:  # noqa: BLE001
                        results["save"] = exc

            threads = [threading.Thread(target=publish), threading.Thread(target=save)]
            [t.start() for t in threads]
            [t.join(timeout=60) for t in threads]
            # Kỳ thi mới phát hành chưa mở phòng nên lưu thang vẫn hợp lệ dù chạy trước hay sau.
            assert results == {"publish": 1, "save": paper_version + 1}, (round_no, results)
    finally:
        cleanup_mysql(factory, ids)
        engine.dispose()
