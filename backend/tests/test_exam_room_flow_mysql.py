"""Luồng thi thử đầu-cuối qua HTTP trên MySQL thật.

Giáo viên tải PDF, lưu đề kèm đáp án, tạo kỳ thi nháp, phát hành. Học sinh xem danh sách, vào phòng, tải đề, lưu,
nộp và nhận biên nhận. Kèm các ca biên: gửi lại sau khi mất phản hồi, bản lưu cũ, token của người khác, đáp án
không lộ ra phía học sinh, tự chốt khi hết giờ.
"""

import os
import uuid
from datetime import timedelta
from io import BytesIO

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.core.clock import center_local_now
from app.core.config import settings
from app.core.enums.user_role import UserRole
from app.core.security import create_access_token
from app.database.database import SessionLocal, engine
from app.main import app
from app.models.exam import Exam, ExamParticipant
from app.models.exam_attempt import ExamAttempt, ExamAttemptEvent, ExamGradeHistory, ExamLateSubmission
from app.models.exam_paper import ExamAnswerKey, ExamPaper
from app.models.exam_source import ExamSourceFile
from app.models.student import Student
from app.models.user import User
from app.modules.exams.attempts.repository import AttemptRepository
from app.modules.exams.attempts.service import AttemptService
from test_exam_readers import make_docx, p, run

pytestmark = pytest.mark.skipif(os.getenv("SCHEDULE_MYSQL_TESTS") != "1", reason="cần MySQL đã chạy alembic upgrade head")

PDF = b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n"


def bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def login(user_id: int) -> dict[str, str]:
    return bearer(create_access_token({"id": user_id}, timedelta(minutes=30)))


@pytest.fixture
def room(monkeypatch, tmp_path):
    monkeypatch.setattr(settings, "exam_source_storage_root", tmp_path)
    tag = uuid.uuid4().hex[:10]
    ids: dict = {}
    with SessionLocal.begin() as db:
        for name, role in (("teacher", UserRole.TEACHER), ("other_teacher", UserRole.TEACHER),
                           ("student", UserRole.STUDENT), ("classmate", UserRole.STUDENT), ("outsider", UserRole.STUDENT)):
            user = User(full_name=name, phone_number=f"{name[:2]}{tag}", hashed_password="x", role=role,
                        is_active=True, must_change_password=False)
            db.add(user)
            db.flush()
            ids[name] = user.id
            if role == UserRole.STUDENT:
                db.add(Student(user_id=user.id, grade=12))
    yield TestClient(app), ids
    with SessionLocal.begin() as db:
        teachers = [ids["teacher"], ids["other_teacher"]]
        exam_ids = list(db.scalars(select(Exam.id).where(Exam.created_by.in_(teachers))))
        attempt_ids = list(db.scalars(select(ExamAttempt.id).where(ExamAttempt.exam_id.in_(exam_ids))))
        for model in (ExamGradeHistory, ExamAttemptEvent, ExamLateSubmission):
            db.execute(delete(model).where(model.attempt_id.in_(attempt_ids)))
        db.execute(delete(ExamAttempt).where(ExamAttempt.id.in_(attempt_ids)))
        db.execute(delete(ExamParticipant).where(ExamParticipant.exam_id.in_(exam_ids)))
        db.execute(delete(Exam).where(Exam.id.in_(exam_ids)))
        paper_ids = list(db.scalars(select(ExamPaper.id).where(ExamPaper.created_by.in_(teachers))))
        db.execute(delete(ExamAnswerKey).where(ExamAnswerKey.paper_id.in_(paper_ids)))
        db.execute(delete(ExamPaper).where(ExamPaper.id.in_(paper_ids)))
        db.execute(delete(ExamSourceFile).where(ExamSourceFile.owner_id.in_(teachers)))
        db.execute(delete(Student).where(Student.user_id.in_([ids["student"], ids["classmate"], ids["outsider"]])))
        db.execute(delete(User).where(User.id.in_(list(ids.values()))))


def publish_exam(client, ids, *, minutes_open=120, duration=90, opens_offset=-5):
    teacher = login(ids["teacher"])
    source = client.post("/teacher/exams/imports/source-files", headers=teacher,
                         files={"file": ("de.pdf", BytesIO(PDF), "application/pdf")}).json()["source_file_id"]
    paper = client.post("/teacher/exams/papers", headers=teacher, json={
        "client_key": str(uuid.uuid4()), "title": "Đề thử", "source_file_id": source,
        "sections": [
            {"title": "PHẦN I", "questions": [{"number": 1, "type": "multiple_choice", "page": 1, "answer": "B"}]},
            {"title": "PHẦN II", "questions": [{"number": 1, "type": "true_false", "answer": {"a": True, "b": False, "c": True, "d": False}}]},
            {"title": "PHẦN III", "questions": [{"number": 1, "type": "short_answer", "answer": "3,5"}]},
        ],
    })
    assert paper.status_code == 201 and paper.json()["missing"] == []
    opens = (center_local_now() + timedelta(minutes=opens_offset)).replace(microsecond=0)
    exam_id = client.post("/teacher/exams", headers=teacher, json={
        "title": "Thi thử", "paper_id": paper.json()["paper_id"], "opens_at": opens.isoformat(),
        "closes_at": (opens + timedelta(minutes=minutes_open)).isoformat(), "duration_minutes": duration,
        "audience": {"student_ids": [ids["student"], ids["classmate"]]},
    }).json()["exam_id"]
    version = client.get(f"/teacher/exams/{exam_id}", headers=teacher).json()["version"]
    published = client.post(f"/teacher/exams/{exam_id}/publish", headers=teacher, json={"version": version})
    assert published.status_code == 200, published.json()
    assert published.json()["participants"] == 2
    return exam_id


FULL = {"1.1": "B", "2.1": {"a": True, "b": False, "c": True, "d": False}, "3.1": "3.5"}


def test_student_can_load_only_images_used_in_their_paper(room):
    client, ids = room
    teacher, student = login(ids["teacher"]), login(ids["student"])
    diagram = "word/media/diagram.png"
    png = b"\x89PNG\r\n\x1a\n"
    document = make_docx(p(run("Câu 1. Xem hình.")),
                         extra_files={diagram: png, "word/media/solution.png": png})
    source = client.post("/teacher/exams/imports/source-files", headers=teacher,
                         files={"file": ("de.docx", document)}).json()["source_file_id"]
    paper = client.post("/teacher/exams/papers", headers=teacher, json={
        "client_key": str(uuid.uuid4()), "title": "Đề có hình", "source_file_id": source,
        "sections": [{"questions": [{
            "number": 1, "type": "short_answer", "answer": "3",
            "content": {"stem": [{"kind": "image", "ref": diagram, "text": "", "latex": "",
                                  "needs_conversion": False}], "options": {}},
        }]}],
    }).json()["paper_id"]
    now = center_local_now()
    exam_url = "/teacher/exams"
    exam_id = client.post(exam_url, headers=teacher, json={
        "title": "Thi thử có hình", "paper_id": paper, "duration_minutes": 30,
        "opens_at": (now - timedelta(minutes=1)).isoformat(),
        "closes_at": (now + timedelta(hours=1)).isoformat(),
        "audience": {"student_ids": [ids["student"]]},
    }).json()["exam_id"]
    draft_url = f"{exam_url}/{exam_id}"
    version = client.get(draft_url, headers=teacher).json()["version"]
    assert client.post(f"{draft_url}/publish", headers=teacher, json={"version": version}).status_code == 200

    started = client.post(f"/student/exams/{exam_id}/start", headers=student,
                          json={"device_id": "diagram-device"}).json()
    question = started["paper"]["sections"][0]["questions"][0]
    assert question["content"]["stem"][0]["ref"] == diagram and "answer" not in question
    token = bearer(started["attempt_token"])
    url = f"/student/exams/attempts/{started['attempt_id']}/paper-image"
    image = client.get(url, headers=token, params={"reference": diagram})
    assert image.status_code == 200 and image.content == png and image.headers["content-type"] == "image/png"
    assert client.get(url, headers=student, params={"reference": diagram}).status_code == 403
    for reference in ("word/media/solution.png", "word/media/../document.xml"):
        assert client.get(url, headers=token, params={"reference": reference}).status_code == 404


def test_trial_exam_end_to_end(room):
    client, ids = room
    exam_id = publish_exam(client, ids)
    student = login(ids["student"])

    listed = client.get("/student/exams", headers=student).json()
    assert [(e["exam_id"], e["state"]) for e in listed] == [(exam_id, "open")]
    assert client.get("/student/exams", headers=login(ids["outsider"])).json() == []
    assert client.post(f"/student/exams/{exam_id}/start", headers=login(ids["outsider"]),
                       json={"device_id": "outsider-device"}).status_code == 403

    started = client.post(f"/student/exams/{exam_id}/start", headers=student, json={"device_id": "device-aaaa"})
    assert started.status_code == 200
    state = started.json()
    attempt_id, token = state["attempt_id"], state["attempt_token"]
    assert state["write_epoch"] == 1 and state["answers"] == {} and not state["takeover_required"]
    # Đề phía học sinh: đủ câu để dựng phiếu, không có trường đáp án nào.
    questions = [q for s in state["paper"]["sections"] for q in s["questions"]]
    assert [q["id"] for q in questions] == ["1.1", "2.1", "3.1"]
    assert all(set(q) <= {"id", "number", "type", "options", "statements", "page", "content"} for q in questions)
    assert all(q.get("content") is None for q in questions)

    paper_file = client.get(f"/student/exams/attempts/{attempt_id}/paper-file", headers=bearer(token))
    assert paper_file.status_code == 200 and paper_file.content == PDF
    assert client.get(f"/student/exams/attempts/{attempt_id}/paper-file", headers=student).status_code == 403  # token đăng nhập không dùng được

    path = f"/student/exams/attempts/{attempt_id}/answers"
    saved = client.put(path, headers=bearer(token), json={"epoch": 1, "base_version": 0, "answers": {"1.1": "A"}})
    assert saved.status_code == 200 and saved.json()["answers_version"] == 1 and saved.json()["attempt_token"] is None
    lost_reply = client.put(path, headers=bearer(token), json={"epoch": 1, "base_version": 0, "answers": {"1.1": "A"}})
    assert lost_reply.status_code == 200 and lost_reply.json()["answers_version"] == 1
    stale = client.put(path, headers=bearer(token), json={"epoch": 1, "base_version": 0, "answers": {"1.1": "C"}})
    assert stale.status_code == 409 and stale.json()["detail"]["code"] == "version_conflict"
    assert stale.json()["detail"]["server_answers"] == {"1.1": "A"}
    bad = client.put(path, headers=bearer(token), json={"epoch": 1, "base_version": 1, "answers": {"2.1": {"a": "true"}}})
    assert bad.status_code == 422 and bad.json()["detail"]["code"] == "invalid_answers"

    # Token của bạn khác không dùng được cho lượt này.
    other = client.post(f"/student/exams/{exam_id}/start", headers=login(ids["classmate"]), json={"device_id": "device-bbbb"}).json()
    assert client.put(path, headers=bearer(other["attempt_token"]),
                      json={"epoch": 1, "base_version": 1, "answers": {"1.1": "D"}}).status_code == 403

    events = client.post("/student/exams/attempts/events",
                         json={"attempt_token": token, "events": [{"type": "blur", "seq": 1}, {"type": "blur", "seq": 1}]})
    assert events.json() == {"recorded": 1}

    submit = {"epoch": 1, "request_id": "submit-0001", "answers": FULL}
    receipt = client.post(f"/student/exams/attempts/{attempt_id}/submit", headers=bearer(token), json=submit)
    assert receipt.status_code == 200
    body = receipt.json()
    assert body["status"] == "submitted" and len(body["receipt_code"]) == 10 and not body["late"]
    assert body["score"] is None  # chưa tới giờ cô cho xem kết quả
    again = client.post(f"/student/exams/attempts/{attempt_id}/submit", headers=bearer(token), json=submit)
    assert again.status_code == 200 and again.json()["receipt_code"] == body["receipt_code"]
    after = client.put(path, headers=bearer(token), json={"epoch": 1, "base_version": 1, "answers": {"1.1": "D"}})
    assert after.status_code == 410 and after.json()["detail"]["receipt_code"] == body["receipt_code"]

    assert [e["state"] for e in client.get("/student/exams", headers=student).json()] == ["submitted"]
    with Session(engine) as db:
        attempt = db.get(ExamAttempt, attempt_id)
        assert attempt.score == attempt.max_score  # chấm đúng cả "3.5" so với đáp án "3,5"


def test_second_device_and_teacher_extension_renew_the_token(room):
    client, ids = room
    exam_id = publish_exam(client, ids)
    student = login(ids["student"])
    first = client.post(f"/student/exams/{exam_id}/start", headers=student, json={"device_id": "device-aaaa"}).json()
    second = client.post(f"/student/exams/{exam_id}/start", headers=student, json={"device_id": "device-bbbb"}).json()
    assert second["takeover_required"] and second["write_epoch"] is None
    taken = client.post(f"/student/exams/attempts/{second['attempt_id']}/take-over",
                        headers=bearer(second["attempt_token"]), json={"device_id": "device-bbbb"}).json()
    assert taken["write_epoch"] == 2
    old = client.put(f"/student/exams/attempts/{first['attempt_id']}/answers", headers=bearer(first["attempt_token"]),
                     json={"epoch": 1, "base_version": 0, "answers": {"1.1": "A"}})
    assert old.status_code == 409 and old.json()["detail"]["code"] == "epoch_mismatch"

    # Giáo viên gia hạn 120 phút: lần lưu kế tiếp trả token mới có hạn đủ dài.
    from app.modules.exams.teacher.monitor.service import TeacherControlService
    with Session(engine) as db:
        TeacherControlService(AttemptService(AttemptRepository(db))).extend_attempt(
            first["attempt_id"], minutes=120, teacher_id=ids["teacher"], reason="Mất điện")
    saved = client.put(f"/student/exams/attempts/{first['attempt_id']}/answers", headers=bearer(taken["attempt_token"]),
                       json={"epoch": 2, "base_version": 0, "answers": {"1.1": "B"}})
    assert saved.status_code == 200 and saved.json()["attempt_token"] is not None


def test_sweeper_closes_abandoned_attempts_and_a_late_submit_is_kept_aside(room):
    client, ids = room
    exam_id = publish_exam(client, ids, minutes_open=60, duration=30, opens_offset=-50)
    student = login(ids["student"])
    state = client.post(f"/student/exams/{exam_id}/start", headers=student, json={"device_id": "device-aaaa"}).json()
    client.put(f"/student/exams/attempts/{state['attempt_id']}/answers", headers=bearer(state["attempt_token"]),
               json={"epoch": 1, "base_version": 0, "answers": {"1.1": "B"}})
    with Session(engine) as db:
        db.get(ExamAttempt, state["attempt_id"]).deadline_at = center_local_now() - timedelta(minutes=1)
        db.commit()

    assert client.get("/student/exams", headers=student).json()[0]["state"] == "closed"
    assert client.post(f"/student/exams/{exam_id}/start", headers=student,
                       json={"device_id": "device-aaaa"}).status_code == 403
    classmate = login(ids["classmate"])
    assert client.get("/student/exams", headers=classmate).json()[0]["state"] == "open"
    assert client.post(f"/student/exams/{exam_id}/start", headers=classmate,
                       json={"device_id": "device-bbbb"}).status_code == 200

    with Session(engine) as db:
        assert AttemptService(AttemptRepository(db)).sweep() == 1
    item = client.get("/student/exams", headers=student).json()[0]
    assert item["state"] == "submitted" and item["receipt_code"]
    late = client.post(f"/student/exams/attempts/{state['attempt_id']}/submit", headers=bearer(state["attempt_token"]),
                       json={"epoch": 1, "request_id": "late-0001", "answers": FULL})
    assert late.status_code == 200 and late.json()["late"] and late.json()["status"] == "auto_submitted"
    with Session(engine) as db:
        assert db.get(ExamAttempt, state["attempt_id"]).answers == {"1.1": "B"}  # bài chính thức là bản đã lưu
        assert len(db.scalars(select(ExamLateSubmission).where(ExamLateSubmission.attempt_id == state["attempt_id"])).all()) == 1


def test_teacher_monitors_reconciles_and_decides_late_work(room):
    client, ids = room
    exam_id = publish_exam(client, ids)
    teacher, other = login(ids["teacher"]), login(ids["other_teacher"])
    student = login(ids["student"])

    published = client.get("/teacher/exams/published", headers=teacher).json()
    assert [(e["exam_id"], e["participants"], e["submitted_students"], e["state"]) for e in published] == [
        (exam_id, 2, 0, "open"),
    ]
    assert client.get("/teacher/exams/published", headers=other).json() == []
    assert client.get("/teacher/exams/published", headers=student).status_code == 403

    state = client.post(f"/student/exams/{exam_id}/start", headers=student, json={"device_id": "device-aaaa"}).json()
    attempt_id, token = state["attempt_id"], state["attempt_token"]
    client.put(f"/student/exams/attempts/{attempt_id}/answers", headers=bearer(token),
               json={"epoch": 1, "base_version": 0, "answers": {"1.1": "B"}})

    monitor = client.get(f"/teacher/exams/{exam_id}/monitor", headers=teacher)
    assert monitor.status_code == 200
    rows = {s["student_id"]: s for s in monitor.json()["students"]}
    assert rows[ids["student"]]["state"] == "in_progress" and rows[ids["classmate"]]["state"] == "not_started"
    assert client.get(f"/teacher/exams/{exam_id}/monitor", headers=other).status_code == 404
    assert client.get(f"/teacher/exams/{exam_id}/monitor", headers=student).status_code == 403
    # Lượt thi phải thuộc đúng kỳ thi trên đường dẫn.
    wrong = client.post(f"/teacher/exams/{exam_id + 100000}/attempts/{attempt_id}/extend", headers=teacher,
                        json={"minutes": 10, "reason": "thử"})
    assert wrong.status_code == 404

    forced = client.post(f"/teacher/exams/{exam_id}/attempts/{attempt_id}/force-submit", headers=teacher,
                         json={"reason": "Em xin nộp sớm vì mệt"})
    assert forced.status_code == 200 and forced.json()["receipt_code"]
    receipt = forced.json()["receipt_code"]

    # Em gửi bài sau khi đã bị nộp thay: bản đó vào hàng chờ, cô chấp nhận thì thành bài chính thức.
    late = client.post(f"/student/exams/attempts/{attempt_id}/submit", headers=bearer(token),
                       json={"epoch": 1, "request_id": "late-0002", "answers": FULL})
    assert late.status_code == 200 and late.json()["late"] and late.json()["receipt_code"] == receipt
    pending = client.get(f"/teacher/exams/{exam_id}/late-submissions", headers=teacher).json()
    assert [(p["attempt_id"], p["decision"]) for p in pending] == [(attempt_id, "pending")]
    decided = client.post(f"/teacher/exams/{exam_id}/late-submissions/{pending[0]['late_id']}/decision",
                          headers=teacher, json={"accept": True, "reason": "Mất mạng lúc nộp, có xác nhận của lớp"})
    assert decided.status_code == 200 and decided.json()["receipt_code"] == receipt
    again = client.post(f"/teacher/exams/{exam_id}/late-submissions/{pending[0]['late_id']}/decision",
                        headers=teacher, json={"accept": False, "reason": "bấm lại"})
    assert again.status_code == 409
    with Session(engine) as db:
        attempt = db.get(ExamAttempt, attempt_id)
        assert attempt.answers == FULL and attempt.score == attempt.max_score and attempt.receipt_code == receipt
        reasons = [g.reason for g in db.scalars(select(ExamGradeHistory).where(ExamGradeHistory.attempt_id == attempt_id))]
        assert sorted(reasons) == ["late_accepted", "teacher_force"]

    csv_text = client.get(f"/teacher/exams/{exam_id}/results.csv", headers=teacher).content.decode("utf-8-sig")
    assert receipt in csv_text and "ma_bien_nhan" in csv_text

    # Điểm ẩn cho tới khi cô công bố.
    assert client.put(f"/teacher/exams/{exam_id}/results-visibility", headers=teacher,
                      json={"visible_at": (center_local_now() - timedelta(minutes=1)).isoformat()}).status_code == 200
    replay = client.post(f"/student/exams/attempts/{attempt_id}/submit", headers=bearer(token),
                         json={"epoch": 1, "request_id": "late-0002", "answers": FULL})
    assert replay.status_code == 200 and replay.json()["score"] is not None

    # Hủy kỳ thi: bạn còn lại không lưu bài được nữa, cô không hủy lần hai được.
    mate = client.post(f"/student/exams/{exam_id}/start", headers=login(ids["classmate"]), json={"device_id": "device-cccc"}).json()
    assert client.post(f"/teacher/exams/{exam_id}/cancel", headers=other, json={"reason": "x"}).status_code == 404
    assert client.post(f"/teacher/exams/{exam_id}/cancel", headers=teacher, json={"reason": "Lộ đề"}).status_code == 200
    assert client.get("/teacher/exams/published", headers=teacher).json()[0]["state"] == "cancelled"
    blocked = client.put(f"/student/exams/attempts/{mate['attempt_id']}/answers", headers=bearer(mate["attempt_token"]),
                         json={"epoch": 1, "base_version": 0, "answers": {"1.1": "A"}})
    assert blocked.status_code == 403
    assert client.post(f"/teacher/exams/{exam_id}/cancel", headers=teacher, json={"reason": "Lộ đề"}).status_code == 409


def test_published_exam_counts_students_with_a_submission_once(room):
    client, ids = room
    exam_id = publish_exam(client, ids)
    teacher, student = login(ids["teacher"]), login(ids["student"])
    for index in range(2):
        state = client.post(f"/student/exams/{exam_id}/start", headers=student,
                            json={"device_id": "device-aaaa"}).json()
        response = client.post(f"/student/exams/attempts/{state['attempt_id']}/submit",
                               headers=bearer(state["attempt_token"]),
                               json={"epoch": state["write_epoch"], "request_id": f"retry-exam-{index}", "answers": FULL})
        assert response.status_code == 200, response.text
        if index == 0:
            extra = client.post(f"/teacher/exams/{exam_id}/students/{ids['student']}/extra-attempt",
                                headers=teacher, json={"reason": "Cho phép thi lại", "minutes": 15})
            assert extra.status_code == 200, extra.text

    row = client.get("/teacher/exams/published", headers=teacher).json()[0]
    assert row["participants"] == row["finished"] == 2
    assert row["submitted_students"] == 1
