"""Luồng thi thử đầu-cuối qua HTTP trên MySQL thật.

Giáo viên tải PDF, lưu đề kèm đáp án, tạo kỳ thi nháp, phát hành. Học sinh xem danh sách, vào phòng, tải đề, lưu,
nộp và nhận biên nhận. Kèm các ca biên: gửi lại sau khi mất phản hồi, bản lưu cũ, token của người khác, đáp án
không lộ ra phía học sinh, tự chốt khi hết giờ.
"""

import os
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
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
from app.models.classroom import Class, ClassEnrollment
from app.models.exam import Exam, ExamParticipant
from app.models.exam_attempt import (
    ExamAttempt,
    ExamAttemptEvent,
    ExamGradeHistory,
    ExamLateSubmission,
)
from app.models.exam_grading import ExamGradingKey, ExamGradingRevision
from app.models.exam_paper import ExamAnswerKey, ExamAnswerKeyRevision, ExamPaper
from app.models.exam_source import ExamSourceFile
from app.models.student import Student
from app.models.user import User
from app.modules.exams.attempts.repository import AttemptRepository
from app.modules.exams.attempts.service import AttemptService
from exam_documents import make_docx, make_pdf, p, run

pytestmark = pytest.mark.skipif(os.getenv("SCHEDULE_MYSQL_TESTS") != "1", reason="cần MySQL đã chạy alembic upgrade head")

PDF = make_pdf([["Exam paper"]])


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
        db.execute(delete(ExamAnswerKeyRevision).where(ExamAnswerKeyRevision.paper_id.in_(paper_ids)))
        db.execute(delete(ExamAnswerKey).where(ExamAnswerKey.paper_id.in_(paper_ids)))
        db.execute(delete(ExamPaper).where(ExamPaper.id.in_(paper_ids)))
        db.execute(delete(ExamSourceFile).where(ExamSourceFile.owner_id.in_(teachers)))
        db.execute(delete(Student).where(Student.user_id.in_([ids["student"], ids["classmate"], ids["outsider"]])))
        db.execute(delete(User).where(User.id.in_(list(ids.values()))))


def notification_history(client, headers):
    before = None
    while True:
        params = {"before": before} if before is not None else {}
        response = client.get("/notifications", headers=headers, params=params)
        assert response.status_code == 200
        page = response.json()
        for item in page["items"]:
            assert before is None or item["id"] < before
            before = item["id"]
            yield item
        if not page["more"]:
            return
        assert page["items"], "Missing cursor for the next notification page"


@pytest.mark.filterwarnings("error:SELECT statement has a cartesian product:sqlalchemy.exc.SAWarning")
def test_bell_batch_limits_each_recipient_and_keeps_unread_outside_page(room):
    from app.core.clock import center_local_now
    from app.models.notification import Notification
    from app.modules.notifications.router import _histories

    client, ids = room
    a, b, empty = ids["student"], ids["teacher"], ids["classmate"]
    with SessionLocal.begin() as db:
        for index in range(24):
            db.add(Notification(user_id=a, topic="practice", created_at=center_local_now(), is_read=index != 0))
            db.add(Notification(user_id=b, topic="reports", created_at=center_local_now(), is_read=True))
    pages = _histories(SessionLocal, {a, b, empty}, None)
    assert len(list(notification_history(client, login(a)))) == 24
    assert pages[empty].items == [] and not pages[empty].unread
    unread = _histories(SessionLocal, {a, b, empty}, None, True)
    assert len(unread[a].items) == 1 and not unread[a].more and not unread[a].items[0].is_read
    assert not unread[b].items and not unread[empty].items
    assert pages[a].unread and not pages[b].unread
    for uid, topic in ((a, "practice"), (b, "reports")):
        page = pages[uid]
        assert page.more and len(page.items) == 20 and all(n.topic == topic for n in page.items)
        assert page == _histories(SessionLocal, {uid}, None)[uid]
        cursor = page.items[-1].id
        older = _histories(SessionLocal, {a, b}, cursor)[uid]
        assert not older.more and len(older.items) == 4
        assert all(n.id < cursor and n.topic == topic for n in older.items)


def test_tuition_serializes_competing_receipts_and_keeps_cancelled_history(room):
    from app.models.schedule import ClassSession, SessionAttendance
    from app.models.tuition import AttendanceCharge, TuitionCharge, TuitionRate, TuitionReceipt
    from tuition import billable_lesson

    client, ids = room
    headers = login(ids["teacher"])
    root = "/teacher/finance"
    date = "2025-12-01"
    ledger_url = root + "?period=" + date + "&received_period=" + date
    with SessionLocal.begin() as db:
        group_id, lesson_id, rate_id = billable_lesson(db, ids["teacher"], ids["student"], date, 90_000)
    try:
        path = root + "/attendance/receipts"
        samples = [dict(client_key=str(uuid.uuid4()), received_on=date, amount=30_000, method="cash",
                        student_id=ids["student"], period=date, expected=90_000, previous_paid=0)
                   for _ in range(2)]
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(lambda body: client.post(path, headers=headers, json=body), samples))
        assert sorted(response.status_code for response in results) == [204, 409], [r.text for r in results]
        winner = samples[next(index for index, response in enumerate(results) if response.status_code == 204)]
        assert client.post(path, headers=headers, json=winner).status_code == 204
        row = client.get(ledger_url, headers=headers).json()["charges"][0]
        assert row["paid"] == 30_000
        receipts = root + f"/charges/{row['id']}/receipts"
        cancel_url = receipts + "/" + winner["client_key"] + "/cancel"
        assert client.put(cancel_url, headers=login(ids["other_teacher"]), json={"reason": "Điều chỉnh"}).status_code == 404
        assert client.put(cancel_url, headers=headers, json={"reason": "Điều chỉnh"}).status_code == 204
        snapshot = client.get(ledger_url, headers=headers).json()
        assert snapshot["charges"][0]["paid"] == 0
        assert snapshot["receipts"][0]["cancellation_reason"] == "Điều chỉnh"
        assert snapshot["receipts"][0]["student_id"] == ids["student"]
        replay = client.post(path, headers=headers, json=winner)
        after = client.get(ledger_url, headers=headers).json()
        assert after == snapshot
        assert len(after["receipts"]) == 1
        assert after["charges"][0]["amount"] - after["charges"][0]["paid"] == 90_000
        assert sum(r["amount"] for r in after["receipts"] if not r["cancelled_at"]) == 0
        assert replay.status_code == 409
        assert replay.json()["detail"]["code"] == "receipt_cancelled"
        different = client.post(path, headers=headers, json={**winner, "amount": 10_000})
        assert different.status_code == 409
        assert different.json()["detail"] == "Mã phiếu đã dùng cho khoản thu khác."
        other_period = root + "?period=2025-11-01&received_period=" + date
        history = client.get(other_period, headers=headers).json()
        assert history["charges"] == []
        assert history["receipts"] == snapshot["receipts"]
        replacement = {**winner, "client_key": str(uuid.uuid4())}
        assert client.post(path, headers=headers, json=replacement).status_code == 204
        assert client.post(path, headers=headers, json=winner).status_code == 409
        current = client.get(ledger_url, headers=headers).json()
        assert current["charges"][0]["paid"] == 30_000
        assert len(current["receipts"]) == 2
        assert sum(r["amount"] for r in current["receipts"] if not r["cancelled_at"]) == 30_000
        assert client.get(ledger_url, headers=login(ids["student"])).status_code == 403
        edit_url = receipts + "/" + replacement["client_key"] + "/correct"
        change = dict(replacement, period=date, student_id=ids["student"], expected=90_000,
                      previous_paid=30_000, source_paid=30_000, source_expected=90_000,
                      amount=140_000, reason="Sai số tiền")
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(lambda _: client.post(edit_url, headers=headers,
                                json=dict(change, client_key=str(uuid.uuid4()))), range(2)))
        assert sorted(r.status_code for r in results) == [204, 409]
        credit = dict(student_id=ids["student"], period=date, amount=50_000, previous_paid=140_000,
                      expected=90_000, kind="carry", client_key=str(uuid.uuid4()))
        refund = dict(credit, client_key=str(uuid.uuid4()), kind="refund", method="cash",
                      reason="Hoàn dư", occurred_on=date)
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(lambda payload: client.post(root + "/adjustments", headers=headers,
                                                                json=payload), [credit, refund]))
        assert sorted(r.status_code for r in results) == [204, 409]
        assert client.get(ledger_url, headers=headers).json()["charges"][0]["paid"] == 90_000
    finally:
        from app.models.tuition_adjustment import TuitionAdjustment
        with SessionLocal.begin() as db:
            db.execute(delete(TuitionAdjustment).where(TuitionAdjustment.teacher_id == ids["teacher"]))
            charges = select(TuitionCharge.id).where(TuitionCharge.teacher_id == ids["teacher"])
            db.execute(delete(TuitionReceipt).where(TuitionReceipt.charge_id.in_(charges)))
            db.execute(delete(AttendanceCharge).where(AttendanceCharge.charge_id.in_(charges)))
            db.execute(delete(TuitionCharge).where(TuitionCharge.teacher_id == ids["teacher"]))
            db.execute(delete(SessionAttendance).where(SessionAttendance.session_id == lesson_id))
            db.execute(delete(ClassSession).where(ClassSession.id == lesson_id))
            db.execute(delete(Class).where(Class.id == group_id))
            db.execute(delete(TuitionRate).where(TuitionRate.id == rate_id))


def publish_exam(client, ids, *, minutes_open=120, duration=90, opens_offset=-5, docx_sections=None, show_correct_answers=False,
                 **options):
    teacher = login(ids["teacher"])
    file = ("de.docx", make_docx(p(run("Đề thử")))) if docx_sections else ("de.pdf", BytesIO(PDF), "application/pdf")
    source = client.post("/teacher/exams/imports/source-files", headers=teacher,
                         files={"file": file}).json()["source_file_id"]
    paper = client.post("/teacher/exams/papers", headers=teacher, json={
        "client_key": str(uuid.uuid4()), "title": "Đề thử", "source_file_id": source,
        "sections": docx_sections or [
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
        "show_correct_answers": show_correct_answers, **options,
    }).json()["exam_id"]
    version = client.get(f"/teacher/exams/{exam_id}", headers=teacher).json()["version"]
    published = client.post(f"/teacher/exams/{exam_id}/publish", headers=teacher, json={"bank_grade": 12, "bank_category": "Tổng ôn", "version": version})
    assert published.status_code == 200, published.json()
    assert published.json()["participants"] == 2
    return exam_id


FULL = {"1.1": "B", "2.1": {"a": True, "b": False, "c": True, "d": False}, "3.1": "3.5"}


@pytest.mark.skipif(os.getenv("EXAM_BROWSER_TEST") != "1", reason="cần Next local và Playwright")
@pytest.mark.parametrize("scenario", ["submit", "expiry"])
def test_mobile_pdf_lobby_browser(room, monkeypatch, scenario):
    import subprocess
    import threading
    from pathlib import Path

    import uvicorn
    from reportlab.pdfgen.canvas import Canvas

    client, ids = room
    data = BytesIO()
    page = Canvas(data)
    page.drawString(50, 720, "1 + 1 = ?    A. 1    B. 2    C. 3    D. 4")
    page.save()
    monkeypatch.setitem(globals(), "PDF", data.getvalue())
    if scenario == "submit":
        from app.core.security import hash_password
        digest = hash_password("exam-test-initial")
        with SessionLocal.begin() as db:
            db.get(User, ids["student"]).hashed_password = digest
    exam = publish_exam(client, ids, opens_offset=0.5 if scenario == "submit" else -5)
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=33921, access_log=False))
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    try:
        script = Path(__file__).resolve().parents[2] / "frontend/tests/examRoom.e2e.cjs"
        subprocess.run(["node", str(script), scenario], input=login(ids["student"])["Authorization"].split()[1],
                       text=True, timeout=110, check=True)
        if scenario == "expiry":
            with SessionLocal() as db:
                attempt = db.scalars(select(ExamAttempt).where(ExamAttempt.exam_id == exam)).one()
                assert (attempt.answers, attempt.answers_version) == ({"1.1": "B"}, 1)
            return
        monitor = client.get(f"/teacher/exams/{exam}/monitor", headers=login(ids["teacher"]))
        submitted = [s for s in monitor.json()["students"] if s["state"] == "submitted"]
        assert len(submitted) == 1 and submitted[0]["receipt_code"]
        assert submitted[0]["answered"] == 3 and submitted[0]["score"] == "1.75"
    finally:
        server.should_exit = True
        thread.join(5)


def test_assistant_monitor_scopes_counts_and_revokes_on_reassignment(room):
    from app.models.classroom import Class, ClassEnrollment

    client, ids = room
    exam_id = publish_exam(client, ids)
    now = center_local_now()
    with SessionLocal.begin() as db:
        assistant = User(full_name="Trợ giảng", phone_number=uuid.uuid4().hex[:10], hashed_password="x",
                         role=UserRole.TEACHING_ASSISTANT, must_change_password=False)
        db.add(assistant)
        db.flush()
        uid = assistant.id
        group = Class(name="12A", grade=12, starts_at=now - timedelta(days=2), assistant_id=uid)
        db.add(group)
        db.flush()
        cid = group.id
        db.add(ClassEnrollment(class_id=cid, student_id=ids["student"], starts_at=now - timedelta(days=1)))
    try:
        path = f"/teacher/exams/{exam_id}"
        headers = login(uid)
        data = client.get(path + "/monitor", headers=headers).json()
        assert data["exam"]["read_only"] and data["totals"]["total"] == 1
        assert [s["student_id"] for s in data["students"]] == [ids["student"]]
        item, = client.get("/teacher/exams/published", headers=headers).json()
        assert item["participants"] == 1
        assert client.get(path + "/results", headers=headers).status_code == 404
        assert client.get(path + "/monitor", headers=login(ids["teacher"])).json()["totals"]["total"] == 2
        with SessionLocal.begin() as db:
            db.get(Class, cid).assistant_id = None
        assert client.get(path + "/monitor", headers=headers).status_code == 404
        assert client.get("/teacher/exams/published", headers=headers).json() == []
    finally:
        with SessionLocal.begin() as db:
            db.execute(delete(ClassEnrollment).where(ClassEnrollment.class_id == cid))
            db.execute(delete(Class).where(Class.id == cid))
            db.execute(delete(User).where(User.id == uid))


def start_attempt(client, ids, exam_id, role):
    response = client.post(f"/student/exams/{exam_id}/start", headers=login(ids[role]), json={"device_id": f"d-{role}"})
    assert response.status_code == 200, response.text
    return response.json()


def submit_attempt(client, attempt, request_id, answers=FULL):
    return client.post(
        f"/student/exams/attempts/{attempt['attempt_id']}/submit", headers=bearer(attempt["attempt_token"]),
        json={"epoch": attempt["write_epoch"], "request_id": request_id, "answers": answers},
    )


def paper_of(exam_id):
    with SessionLocal() as db:
        paper_id = db.get(Exam, exam_id).paper_id
        return paper_id, db.get(ExamGradingKey, exam_id).version


def test_changing_answers_after_publish_regrades_submitted_work_and_keeps_history(room):
    client, ids = room
    teacher = login(ids["teacher"])
    exam_id = publish_exam(client, ids)
    student = start_attempt(client, ids, exam_id, "student")
    assert submit_attempt(client, student, "regrade-student").status_code == 200
    classmate = start_attempt(client, ids, exam_id, "classmate")  # đang làm lúc cô đổi đáp án
    paper_id, version = paper_of(exam_id)

    changed = client.put(f"/teacher/exams/{exam_id}/answer-key", headers=teacher,
                         json={"version": version, "answers": {"1.1": "C"}})
    assert changed.status_code == 200, changed.text
    assert changed.json()["regraded"] == 1  # chỉ bài đã nộp; bài đang làm chấm khi nộp

    assert submit_attempt(client, classmate, "regrade-classmate").status_code == 200
    with SessionLocal() as db:
        key = db.get(ExamGradingKey, exam_id)
        attempts = {a.student_id: a for a in db.scalars(select(ExamAttempt).where(ExamAttempt.exam_id == exam_id))}
        # Cả bài nộp trước và bài nộp sau khi đổi đều mất điểm câu 1.1 như nhau.
        assert attempts[ids["student"]].score == attempts[ids["classmate"]].score < attempts[ids["student"]].max_score
        history = db.execute(
            select(ExamGradeHistory.answer_key_version, ExamGradeHistory.reason)
            .where(ExamGradeHistory.attempt_id == attempts[ids["student"]].id).order_by(ExamGradeHistory.id)
        ).all()
        assert [tuple(row) for row in history] == [(key.version - 1, "submit"), (key.version, "answer_key_changed")]
        revision = db.scalars(select(ExamGradingRevision).where(ExamGradingRevision.exam_id == exam_id)).one()
        assert revision.version == key.version - 1 and revision.key["1.1"]["correct"] == "B"
        assert revision.replaced_by == ids["teacher"]


def test_live_scores_are_private_and_follow_regrading(room, monkeypatch):
    import json

    from app.core import changes
    from app.modules.exams.student.room.router import _read_scores

    monkeypatch.setattr(changes, "CHECKS", 1)
    client, ids = room
    exam_id = publish_exam(client, ids)
    students = [ids["student"], ids["classmate"]]

    def revision(uid):
        response = client.get("/changes/stream", headers=login(uid))
        return json.loads(response.text.removeprefix("data: "))

    def scores(uid):
        response = client.get("/student/exams/scores", headers=login(uid))
        assert response.status_code == 200 and response.headers["cache-control"] == "private, no-store"
        return response.json()

    first, second = [start_attempt(client, ids, exam_id, role) for role in ("student", "classmate")]
    before, other = map(revision, students)
    assert submit_attempt(client, first, "scores-first").status_code == 200
    assert revision(students[0])["scores"] != before["scores"]
    assert revision(students[1])["scores"] == other["scores"]
    assert scores(students[1]) == []
    assert submit_attempt(client, second, "scores-second", {"1.1": "C"}).status_code == 200
    grouped = _read_scores(SessionLocal, set(students))
    for uid, attempt in zip(students, (first, second)):
        assert [item.attempt_id for item in grouped[uid]] == [attempt["attempt_id"]]
        assert set(scores(uid)[0]) == {"title", "score", "max_score", "submitted_at", "attempt_id"}
    assert scores(ids["outsider"]) == []
    assert client.get("/student/exams/scores", headers=login(ids["teacher"])).status_code == 403
    previous = revision(students[0])
    paper_id, version = paper_of(exam_id)
    changed = client.put(f"/teacher/exams/{exam_id}/answer-key", headers=login(ids["teacher"]),
                         json={"version": version, "answers": {"1.1": "C"}})
    assert changed.json()["regraded"] == 2
    assert revision(students[0])["exams"] != previous["exams"]
    assert float(scores(students[0])[0]["score"]) < float(grouped[students[0]][0].score)
    assert float(scores(students[1])[0]["score"]) > float(grouped[students[1]][0].score)


def test_submission_racing_an_answer_change_is_graded_with_the_final_key(room):
    client, ids = room
    teacher = login(ids["teacher"])
    exam_id = publish_exam(client, ids)
    attempts = [start_attempt(client, ids, exam_id, role) for role in ("student", "classmate")]
    paper_id, version = paper_of(exam_id)

    with ThreadPoolExecutor(max_workers=3) as pool:
        submits = [pool.submit(submit_attempt, client, attempt, f"race-submit-{i}") for i, attempt in enumerate(attempts)]
        change = pool.submit(client.put, f"/teacher/exams/{exam_id}/answer-key", headers=teacher,
                             json={"version": version, "answers": {"1.1": "C"}})
        results = [future.result() for future in submits]
        assert all(r.status_code == 200 for r in results), [r.text for r in results]
        assert change.result().status_code == 200, change.result().text

    with SessionLocal() as db:
        key_version = db.get(ExamGradingKey, exam_id).version
        for attempt in db.scalars(select(ExamAttempt).where(ExamAttempt.exam_id == exam_id)):
            latest = db.scalars(select(ExamGradeHistory).where(ExamGradeHistory.attempt_id == attempt.id)
                                .order_by(ExamGradeHistory.id.desc()).limit(1)).one()
            # Dù nộp trước, trong hay sau lúc đổi, điểm hiện hành là điểm theo đáp án mới nhất.
            assert latest.answer_key_version == key_version and latest.score == attempt.score
            assert attempt.score < attempt.max_score


def test_results_return_birth_date_and_use_only_unambiguous_class(room):
    client, ids = room
    teacher = login(ids["teacher"])
    exam_id = publish_exam(client, ids)
    class_ids = []
    try:
        with SessionLocal.begin() as db:
            before_exam = db.get(Exam, exam_id).opens_at - timedelta(days=1)
            db.get(Student, ids["student"]).date_of_birth = date(2009, 3, 14)
            for name in ("Toán 12A", "Toán 12B"):
                classroom = Class(name=name, grade=12, starts_at=before_exam)
                db.add(classroom)
                db.flush()
                class_ids.append(classroom.id)
            for role, class_id in (("student", class_ids[0]), ("classmate", class_ids[0]), ("classmate", class_ids[1])):
                db.add(ClassEnrollment(student_id=ids[role], class_id=class_id, starts_at=before_exam))

        for role in ("student", "classmate"):
            start = client.post(f"/student/exams/{exam_id}/start", headers=login(ids[role]),
                                json={"device_id": f"results-{role}"})
            assert start.status_code == 200, start.text
            attempt = start.json()
            submitted = client.post(
                f"/student/exams/attempts/{attempt['attempt_id']}/submit", headers=bearer(attempt["attempt_token"]),
                json={"epoch": attempt["write_epoch"], "request_id": f"results-{role}", "answers": FULL},
            )
            assert submitted.status_code == 200, submitted.text
        result = client.get(f"/teacher/exams/{exam_id}/results", headers=teacher)
        assert result.status_code == 200, result.text
        rows = {row["student_id"]: row for row in result.json()}
        assert (rows[ids["student"]]["class_name"], rows[ids["student"]]["date_of_birth"]) == ("Toán 12A", "2009-03-14")
        assert (rows[ids["classmate"]]["class_name"], rows[ids["classmate"]]["date_of_birth"]) == (None, None)
    finally:
        if class_ids:
            with SessionLocal.begin() as db:
                db.execute(delete(ClassEnrollment).where(ClassEnrollment.class_id.in_(class_ids)))
                db.execute(delete(Class).where(Class.id.in_(class_ids)))


def bank_paper_ids(client, ids):
    return {row["paper_id"] for row in client.get("/teacher/exam-bank/papers", headers=login(ids["teacher"])).json()}


def test_publishing_moves_the_new_paper_into_the_bank_only_when_the_teacher_keeps_the_option(room):
    client, ids = room
    kept, _ = paper_of(publish_exam(client, ids))
    private, _ = paper_of(publish_exam(client, ids, save_to_bank=False))

    assert kept in bank_paper_ids(client, ids)
    assert private not in bank_paper_ids(client, ids)


def test_lobby_opens_ten_minutes_early_but_the_paper_waits_for_the_opening_time(room):
    client, ids = room
    lobby = publish_exam(client, ids, opens_offset=5)
    no_lobby = publish_exam(client, ids, opens_offset=5, early_entry=False)
    later = publish_exam(client, ids, opens_offset=15)

    listed = {row["exam_id"]: row for row in client.get("/student/exams", headers=login(ids["student"])).json()}
    assert listed[lobby]["state"] == "lobby"
    assert 280 <= listed[lobby]["opens_in_seconds"] <= 300
    assert listed[no_lobby]["state"] == "upcoming" and listed[no_lobby]["opens_in_seconds"] is None
    assert listed[later]["state"] == "upcoming"
    for exam in (no_lobby, later):
        assert client.get(f"/student/exams/{exam}/lobby/pdf", headers=login(ids["student"])).status_code == 204
    early = client.post(f"/student/exams/{lobby}/start", headers=login(ids["student"]), json={"device_id": "d-student"})
    assert early.status_code == 403

    with SessionLocal.begin() as db:
        db.get(Exam, lobby).opens_at = center_local_now() - timedelta(seconds=1)
    assert start_attempt(client, ids, lobby, "student")["status"] == "in_progress"


def test_monitor_receives_live_counters_without_saving_answers(room):
    client, ids = room
    exam_id = publish_exam(client, ids)
    state = start_attempt(client, ids, exam_id, "student")

    def report(seq, exits, epoch=1, away_ms=0):
        body = {"attempt_token": state["attempt_token"],
                "events": [{"type": "fullscreen_exit", "seq": seq}] if seq else [],
                "integrity": {"epoch": epoch, "fullscreen_exit_count": exits, "offline_count": 0,
                              "away_count": int(away_ms > 0), "away_ms": away_ms}}
        return client.post("/student/exams/attempts/events", json=body).json()["recorded"]

    def monitor():
        result = client.get(f"/teacher/exams/{exam_id}/monitor", headers=login(ids["teacher"])).json()
        return next(s for s in result["students"] if s["student_id"] == ids["student"])

    assert report(1, 1) == 1
    assert monitor()["integrity"] == "warning"
    assert report(1, 3) == 0
    assert report(2, 3, epoch=2) == 1
    assert monitor()["fullscreen_exit_count"] == 1
    assert report(None, 0, away_ms=30000) == 0
    row = monitor()
    assert row["fullscreen_exit_count"] == 1 and row["integrity"] == "flagged"
    assert report(3, 3) == 1
    assert len(monitor()["integrity_reasons"]) == 2
    path = f"/teacher/exams/{exam_id}/attempts/{state['attempt_id']}/events"
    headers = login(ids["teacher"])
    assert client.get(path, headers=login(ids["student"])).status_code == 403
    assert client.get(path.replace(f"/{exam_id}/", "/999999999/"), headers=headers).status_code == 404
    response = client.get(path, headers=headers)
    assert response.status_code == 200, response.text
    assert response.headers["cache-control"] == "no-store"
    records = response.json()["items"]
    assert [r["type"] for r in records] == ["fullscreen_exit"] * 3
    assert all(set(r) == {"id", "type", "server_at"} for r in records)
    assert client.get(path, headers=headers, params={"before": records[1]["id"]}).json()["items"] == records[2:]
    with SessionLocal() as db:
        attempt = db.get(ExamAttempt, state["attempt_id"])
        assert attempt.answers_version == 0 and attempt.score is None and attempt.status == "in_progress"


def test_lobby_stream_and_snapshot_are_private_and_do_not_start_attempts(room, monkeypatch):
    import json

    from app.modules.exams.student.room import router

    monkeypatch.setattr(router, "LOBBY_TICKS", 1)
    client, ids = room
    exam_id = publish_exam(client, ids, opens_offset=5)
    url = f"/student/exams/{exam_id}/lobby"
    student = login(ids["student"])
    for role in ("outsider", "teacher"):
        assert client.get(url + "?stream=true", headers=login(ids[role])).status_code == 403
    initial = client.get(url, headers=student)
    assert initial.headers["cache-control"] == "private, no-store"
    assert initial.json()["state"] == "lobby"
    assert set(initial.json()) == {"state", "opens_at", "closes_at", "duration_minutes", "server_now"}
    stream = client.get(url + "?stream=true", headers=student)
    assert json.loads(stream.text.removeprefix("data: "))["state"] == "lobby"
    assert client.post(f"/teacher/exams/{exam_id}/cancel", headers=login(ids["teacher"]),
                       json={"reason": "Hủy phòng chờ"}).status_code == 200
    assert client.get(url, headers=student).json()["state"] == "cancelled"
    with SessionLocal() as db:
        assert db.scalar(select(ExamAttempt.id).where(ExamAttempt.exam_id == exam_id)) is None


@pytest.mark.parametrize("scenario", ["normal", "stale", "collision", "duplicate"])
def test_simultaneous_receipts(room, monkeypatch, scenario):
    from app.modules.exams.attempts import service
    from app.modules.exams.attempts.token import verify_attempt_token
    from app.modules.exams.domain.exceptions import EpochMismatch
    from app.modules.exams.student.room.router import _submissions
    from app.modules.exams.student.room.schemas import SubmitRequest

    client, ids = room
    eid = publish_exam(client, ids)
    first, second = [start_attempt(client, ids, eid, role) for role in ("student", "classmate")]
    now = center_local_now()
    def item(attempt, answers, epoch_delta=0):
        return (verify_attempt_token(attempt["attempt_token"]),
                SubmitRequest(epoch=attempt["write_epoch"] + epoch_delta, request_id="same-key", answers=answers), now)

    items = [item(second, {}, int(scenario == "stale")), item(first, FULL)]
    if scenario == "duplicate":
        items[0] = items[1]
    if scenario == "collision":
        new = service.new_receipt_code
        code = new()
        codes = iter([code, code])
        monkeypatch.setattr(service, "new_receipt_code", lambda: next(codes, new()))
    if scenario == "normal":
        # Exercise the fast path directly so a silent fallback cannot mask invalid MySQL.
        from app.modules.exams.student.room.router import get_room_service
        with SessionLocal.begin() as db:
            other, result = get_room_service(db).attempts.submit_group(items)
    else:
        other, result = _submissions(SessionLocal, items)
    assert result.attempt_id == first["attempt_id"]
    assert submit_attempt(client, first, "same-key").json()["receipt_code"] == result.receipt_code
    if scenario == "stale":
        assert isinstance(other, EpochMismatch)
    elif scenario == "duplicate":
        assert other.receipt_code == result.receipt_code
    else:
        assert other.attempt_id == second["attempt_id"]
        assert other.receipt_code != result.receipt_code and other.score < result.score
    with SessionLocal() as db:
        for attempt in [first, second]:
            aid = attempt["attempt_id"]
            history = list(db.scalars(select(ExamGradeHistory).where(ExamGradeHistory.attempt_id == aid)))
            expected = attempt is first or scenario in ("normal", "collision")
            assert len(history) == int(expected)
            assert db.get(ExamAttempt, aid).answers == (FULL if attempt is first else {})


@pytest.mark.parametrize("forced", [False, True])
def test_batch_finalization_does_not_wait_for_unrelated_attempt(room, forced):
    from app.modules.exams.attempts.token import verify_attempt_token
    from app.modules.exams.student.room.schemas import SubmitRequest
    from app.modules.exams.teacher.control.service import TeacherControlService

    client, ids = room
    eid = publish_exam(client, ids)
    first = start_attempt(client, ids, eid, "student")
    second = start_attempt(client, ids, eid, "classmate")
    aid = second["attempt_id"]

    def finish():
        with SessionLocal() as db:
            attempts = AttemptService(AttemptRepository(db))
            if forced:
                return TeacherControlService(attempts).force_submit_group(eid, ids["teacher"], {aid: "Chốt bài"})[aid]
            request = SubmitRequest(epoch=second["write_epoch"], request_id="group-v08", answers=FULL)
            with db.begin():
                return attempts.submit_group([(verify_attempt_token(second["attempt_token"]), request, center_local_now())])[0]

    with ThreadPoolExecutor(max_workers=1) as pool:
        with SessionLocal.begin() as other:
            held = other.get(ExamAttempt, first["attempt_id"], with_for_update=True)
            assert pool.submit(finish).result(timeout=5).attempt_id == aid
            assert held.status == "in_progress"
    with SessionLocal() as db:
        assert db.get(ExamAttempt, aid).status == ("auto_submitted" if forced else "submitted")


def test_first_entry_group_excludes_outsiders_existing_attempts_and_early_requests(room):
    from app.modules.exams.attempts.token import verify_attempt_token
    from app.modules.exams.student.room.router import get_room_service

    client, ids = room
    exam_id = publish_exam(client, ids, opens_offset=5)
    devices = {ids[name]: f"device-{name}" for name in ("student", "classmate", "outsider")}
    with SessionLocal() as db:
        service = get_room_service(db)
        assert service.start_first_group(exam_id, devices) == {}
        with db.begin():
            db.get(Exam, exam_id).opens_at = center_local_now() - timedelta(seconds=2)
        results = service.start_first_group(exam_id, devices)
        assert set(results) == {ids["student"], ids["classmate"]}
        for uid, result in results.items():
            claims = verify_attempt_token(result.attempt_token)
            assert (claims.student_id, claims.attempt_id) == (uid, result.attempt_id)
        assert service.start_first_group(exam_id, devices) == {}
    other_device = start_attempt(client, ids, exam_id, "student")
    assert other_device["takeover_required"] and other_device["write_epoch"] is None


def test_individual_homework_windows_and_transfer_during_attempt(room):
    from app.modules.exams.homework import move_homework

    client, ids = room
    eid = publish_exam(client, ids, minutes_open=120, duration=90)
    now = center_local_now().replace(microsecond=0)
    sid, other = ids["student"], ids["classmate"]
    with SessionLocal.begin() as db:
        exam = db.get(Exam, eid)
        exam.kind = "homework"
        for uid, minutes in [(sid, 30), (other, -1)]:
            p = db.get(ExamParticipant, (eid, uid))
            p.homework_session_id = 101
            p.homework_due_at = now + timedelta(minutes=minutes)
    blocked = client.post(f"/student/exams/{eid}/start", headers=login(other), json={"device_id": "closed-device"})
    assert blocked.status_code == 403
    start_attempt(client, ids, eid, "student")
    for minutes in (45, 15):
        with SessionLocal.begin() as db:
            move_homework(db, [sid], 101, now + timedelta(minutes=minutes), now)
        with SessionLocal() as db:
            attempt = db.scalar(select(ExamAttempt).where(ExamAttempt.exam_id == eid))
            assert attempt.deadline_at == now + timedelta(minutes=minutes)
            assert db.get(ExamParticipant, (eid, other)).homework_due_at == now - timedelta(minutes=1)


def test_teacher_adds_existing_student_to_open_exam_without_creating_an_attempt(room):
    client, ids = room
    exam_id = publish_exam(client, ids, minutes_open=25, duration=20)
    teacher = login(ids["teacher"])
    outsider = login(ids["outsider"])
    base = f"/teacher/exams/{exam_id}"
    students_url = base + "/students"
    search = base + "/addable-students"
    body = {"student_id": ids["outsider"]}
    with SessionLocal.begin() as db:
        exam = db.get(Exam, exam_id)
        exam.closes_at = center_local_now() + timedelta(minutes=4)

    assert client.get("/student/exams", headers=outsider).json() == []
    assert client.get(search, headers=login(ids["other_teacher"]), params={"q": "outsider"}).status_code == 404
    assert client.post(students_url, headers=login(ids["other_teacher"]), json=body).status_code == 404
    assert client.post(students_url, headers=outsider, json=body).status_code == 403
    options = client.get(search, headers=teacher, params={"q": "outside"}).json()
    assert any(row["student_id"] == ids["outsider"] for row in options)
    assert all(set(row) == {"student_id", "full_name", "grade", "phone_last_four"} for row in options)
    assert client.post(students_url, headers=teacher, json={"student_id": ids["teacher"]}).status_code == 409

    def add_student():
        response = client.post(students_url, headers=teacher, json=body)
        assert response.status_code == 200, response.text
        return response.json()["added"]

    with ThreadPoolExecutor(max_workers=2) as executor:
        requests = [executor.submit(add_student) for _ in range(2)]
        assert sorted(request.result() for request in requests) == [False, True]

    monitor = client.get(base + "/monitor", headers=teacher).json()
    added = [row for row in monitor["students"] if row["student_id"] == ids["outsider"]]
    assert len(added) == 1 and added[0]["attempt_id"] is None and added[0]["state"] == "not_started"
    assert all(row["student_id"] != ids["outsider"] for row in client.get(search, headers=teacher, params={"q": "outsider"}).json())

    listed = client.get("/student/exams", headers=outsider).json()
    assert len(listed) == 1 and listed[0]["exam_id"] == exam_id and listed[0]["attempt_id"] is None
    start = client.post(f"/student/exams/{exam_id}/start", headers=outsider, json={"device_id": "added-device"})
    assert start.status_code == 200, start.text
    assert start.json()["deadline_at"] == monitor["exam"]["closes_at"]


def test_teacher_cannot_add_student_to_closed_exam_or_locked_account(room):
    client, ids = room
    exam_id = publish_exam(client, ids)
    teacher = login(ids["teacher"])
    url = f"/teacher/exams/{exam_id}/students"
    body = {"student_id": ids["outsider"]}
    with SessionLocal.begin() as db:
        db.get(User, ids["outsider"]).is_active = False
    assert client.post(url, headers=teacher, json=body).status_code == 409
    with SessionLocal.begin() as db:
        db.get(User, ids["outsider"]).is_active = True
        db.get(Exam, exam_id).closes_at = center_local_now() - timedelta(seconds=1)
    assert client.post(url, headers=teacher, json=body).status_code == 409
    with SessionLocal() as db:
        assert db.get(ExamParticipant, (exam_id, ids["outsider"])) is None


def test_teacher_can_grant_first_attempt_after_close_without_reopening_room(room):
    client, ids = room
    exam_id = publish_exam(client, ids, show_correct_answers=True)
    with SessionLocal.begin() as db:
        db.get(Exam, exam_id).closes_at = center_local_now() - timedelta(seconds=1)
    teacher = login(ids["teacher"])
    url = f"/teacher/exams/{exam_id}/students"
    body = {"student_id": ids["outsider"], "minutes_after_close": 12}
    assert client.post(url, headers=teacher, json=body).json()["added"]
    assert not client.post(url, headers=teacher, json=body).json()["added"]
    start = f"/student/exams/{exam_id}/start"
    assert client.post(start, headers=login(ids["classmate"]), json={"device_id": "other-device"}).status_code == 403
    listed = client.get("/student/exams", headers=login(ids["outsider"])).json()
    assert listed[0]["state"] == "in_progress"
    response = client.post(start, headers=login(ids["outsider"]), json={"device_id": "late-device"})
    assert response.status_code == 200, response.text
    with SessionLocal() as db:
        attempt = db.get(ExamAttempt, response.json()["attempt_id"])
        assert attempt.attempt_no == 1 and attempt.granted_by == ids["teacher"]
        assert attempt.deadline_at - attempt.started_at == timedelta(minutes=12)


def test_teacher_cannot_add_student_after_answers_can_be_seen(room):
    client, ids = room
    exam_id = publish_exam(client, ids, show_correct_answers=True)
    for role in ("student", "classmate"):
        state = client.post(f"/student/exams/{exam_id}/start", headers=login(ids[role]),
                            json={"device_id": f"device-{role}"}).json()
        response = client.post(
            f"/student/exams/attempts/{state['attempt_id']}/submit", headers=bearer(state["attempt_token"]),
            json={"epoch": state["write_epoch"], "request_id": f"submit-{role}", "answers": FULL},
        )
        assert response.status_code == 200, response.text
    review = client.get(f"/student/exams/{exam_id}/review", headers=login(ids["student"]))
    assert review.json()["correct_answers"]["1.1"] == "B"
    response = client.post(f"/teacher/exams/{exam_id}/students", headers=login(ids["teacher"]),
                           json={"student_id": ids["outsider"]})
    assert response.status_code == 409


def test_extra_attempt_checks_previous_attempt_even_after_replacement_has_finished(room):
    client, ids = room
    exam_id = publish_exam(client, ids)
    student = login(ids["student"])
    teacher = login(ids["teacher"])
    start_url = f"/student/exams/{exam_id}/start"
    grant_url = f"/teacher/exams/{exam_id}/students/{ids['student']}/extra-attempt"
    review_url = f"/student/exams/{exam_id}/review"

    def start_and_submit(device, request_id, answers):
        start = client.post(start_url, headers=student, json={"device_id": device})
        assert start.status_code == 200, start.text
        state = start.json()
        attempt_id = state["attempt_id"]
        response = client.post(
            f"/student/exams/attempts/{attempt_id}/submit", headers=bearer(state["attempt_token"]),
            json={"epoch": state["write_epoch"], "request_id": request_id, "answers": answers},
        )
        assert response.status_code == 200, response.text
        return attempt_id

    first = start_and_submit("extra-device-1", "submit-before-extra", FULL)
    before_grant = client.get(review_url, headers=student).json()
    payload = {"previous_attempt_id": first, "minutes": 25}
    granted = client.post(grant_url, headers=teacher, json=payload)
    assert granted.status_code == 200, granted.text
    second = granted.json()["attempt_id"]
    assert second != first
    listed = client.get("/student/exams", headers=student).json()[0]
    assert listed["attempt_id"] == second and listed["state"] == "in_progress"
    original = client.get(review_url, headers=student, params={"attempt_id": first})
    assert original.status_code == 200 and original.json() == before_grant
    assert client.get(review_url, headers=student, params={"attempt_id": second}).status_code == 404
    assert client.get(review_url, headers=login(ids["classmate"]), params={"attempt_id": first}).status_code == 404
    assert client.get(f"/student/exams/{exam_id + 100000}/review", headers=student,
                      params={"attempt_id": first}).status_code == 404
    file_url = f"{review_url}/paper-file"
    from app.modules.exams.student.room.router import _pdf_files

    pairs = {(ids["student"], n) for n in (0, first, second)} | {(ids["classmate"], first)}
    files = _pdf_files(SessionLocal, pairs, exam_id)
    assert set(files) == {(ids["student"], first)}
    assert files[ids["student"], first].read_bytes() == PDF
    from base64 import b64decode

    from app.modules.dashboard.student import live_reads

    def grouped(headers, attempt):
        return client.get("/student/live-reads", headers=headers, params={
            "part": ["notifications", "review_pdf"], "review_exam_id": exam_id,
            "review_attempt_id": attempt,
        })

    bundled = grouped(student, first).json()
    from hashlib import sha256
    assert client.get(review_url, headers=student, params={"attempt_id": first}).json()["pdf_size"] == len(PDF)
    digest = {"part": "review_pdf_sha256", "review_exam_id": exam_id, "review_attempt_id": first}
    assert client.get("/student/live-reads", params=digest, headers=student).json() == {
        "review_pdf_sha256": sha256(PDF).hexdigest(),
    }
    assert client.get("/student/live-reads", params=digest, headers=login(ids["classmate"])).json() == {}
    assert client.get("/student/live-reads", params={**digest, "review_attempt_id": second}, headers=student).json() == {}
    assert client.get("/student/live-reads", params={"part": "review_pdf_sha256"}, headers=student).status_code == 422
    assert b64decode(bundled["review_pdf"]) == PDF
    assert bundled["notifications"] == client.get("/notifications", headers=student).json()
    assert "review_pdf" not in grouped(student, second).json()
    assert "review_pdf" not in grouped(login(ids["classmate"]), first).json()
    assert grouped(teacher, first).status_code == 403
    assert client.get("/student/live-reads?part=review_pdf", headers=student).status_code == 422
    from unittest.mock import patch
    with patch.object(live_reads, "INLINE_LIMIT", len(PDF) - 1):
        assert "review_pdf" not in grouped(student, first).json()
    assert _pdf_files(SessionLocal, pairs, exam_id + 100000) == {}
    assert client.get(file_url, headers=student).status_code == 404
    assert client.get(file_url, headers=teacher).status_code == 403
    assert set(_pdf_files(SessionLocal, pairs, None)) == {(ids["student"], first), (ids["student"], second)}
    assert client.get(file_url, headers=student, params={"attempt_id": first}).content == PDF
    assert client.get(file_url, headers=student, params={"attempt_id": second}).status_code == 404
    assert client.get(file_url, headers=login(ids["classmate"]), params={"attempt_id": first}).status_code == 404

    assert start_and_submit("extra-device-2", "submit-after-extra", {}) == second
    replacement = client.get(review_url, headers=student).json()
    assert replacement["receipt_code"] != before_grant["receipt_code"] and replacement["answers"] == {}
    assert client.get(review_url, headers=student, params={"attempt_id": first}).json() == before_grant
    stale = client.post(grant_url, headers=teacher, json=payload)
    assert stale.status_code == 409 and "đã thay đổi" in stale.json()["detail"]["message"]
    with SessionLocal() as db:
        attempts = list(db.scalars(select(ExamAttempt).where(
            ExamAttempt.exam_id == exam_id, ExamAttempt.student_id == ids["student"],
        ).order_by(ExamAttempt.attempt_no)))
        assert [attempt.id for attempt in attempts] == [first, second]
        assert attempts[1].deadline_at - attempts[1].started_at == timedelta(minutes=25)
        assert attempts[1].grant_reason is None
        audit = db.scalar(select(ExamAttemptEvent).where(
            ExamAttemptEvent.attempt_id == second, ExamAttemptEvent.type == "teacher_grant",
        ))
        assert audit.payload == {"teacher_id": ids["teacher"], "previous_attempt_id": first}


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
    assert client.post(f"{draft_url}/publish", headers=teacher, json={"bank_grade": 12, "bank_category": "Tổng ôn", "version": version}).status_code == 200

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

    review_url = f"/student/exams/{exam_id}/review/paper-image"
    params = {"attempt_id": started["attempt_id"], "reference": diagram}
    assert client.get(review_url, headers=student, params=params).status_code == 404
    submitted = client.post(f"/student/exams/attempts/{started['attempt_id']}/submit", headers=token,
                            json={"epoch": started["write_epoch"], "request_id": "submit-diagram", "answers": {}})
    assert submitted.status_code == 200, submitted.text
    assert client.get(review_url, headers=student, params=params).content == png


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
    assert other["paper"] == state["paper"]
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
    assert body["score"] is not None and body["score"] == body["max_score"]
    assert "correct_answers" not in body
    again = client.post(f"/student/exams/attempts/{attempt_id}/submit", headers=bearer(token), json=submit)
    assert again.status_code == 200 and again.json()["receipt_code"] == body["receipt_code"]
    after = client.put(path, headers=bearer(token), json={"epoch": 1, "base_version": 1, "answers": {"1.1": "D"}})
    assert after.status_code == 410 and after.json()["detail"]["receipt_code"] == body["receipt_code"]

    assert [e["state"] for e in client.get("/student/exams", headers=student).json()] == ["submitted"]
    with Session(engine) as db:
        attempt = db.get(ExamAttempt, attempt_id)
        assert attempt.score == attempt.max_score  # chấm đúng cả "3.5" so với đáp án "3,5"


@pytest.mark.parametrize("blocked", ["account", "exam"])
def test_submit_rechecks_access_after_start(room, blocked):
    client, ids = room
    exam_id = publish_exam(client, ids)
    state = client.post(f"/student/exams/{exam_id}/start", headers=login(ids["student"]),
                        json={"device_id": "qa-alerts-device"}).json()
    with SessionLocal.begin() as db:
        if blocked == "account":
            db.get(User, ids["student"]).is_active = False
        else:
            db.get(Exam, exam_id).status = "cancelled"
    response = client.post(f"/student/exams/attempts/{state['attempt_id']}/submit",
                           headers=bearer(state["attempt_token"]),
                           json={"epoch": 1, "request_id": "qa-alerts-access", "answers": FULL})
    assert response.status_code == 403
    with SessionLocal() as db:
        assert db.get(ExamAttempt, state["attempt_id"]).status == "in_progress"


@pytest.mark.parametrize("scenario", ["all_submitted", "disabled", "absent", "still_working"])
def test_review_releases_answers_only_when_allowed(room, scenario):
    client, ids = room
    exam_id = publish_exam(client, ids, show_correct_answers=scenario != "disabled")
    url = f"/student/exams/{exam_id}/review"
    student = login(ids["student"])
    classmate = login(ids["classmate"])

    def start(headers, device):
        response = client.post(f"/student/exams/{exam_id}/start", headers=headers, json={"device_id": device})
        assert response.status_code == 200
        return response.json()

    def submit(state, request_id):
        response = client.post(f"/student/exams/attempts/{state['attempt_id']}/submit",
                               headers=bearer(state["attempt_token"]),
                               json={"epoch": 1, "request_id": request_id, "answers": FULL})
        assert response.status_code == 200, response.text
        assert response.json()["score"] == response.json()["max_score"]
        assert "correct_answers" not in response.json()

    first = start(student, "device-aaaa")
    assert client.get(url, headers=student).status_code == 404
    submit(first, "review-first")
    own = client.get(url, headers=student)
    assert own.status_code == 200 and own.headers["Cache-Control"] == "private, no-store"
    assert own.json()["paper"] == first["paper"] and own.json()["answers"] == FULL
    assert own.json()["score"] is not None
    assert "correct_answers" not in own.json()
    assert own.json()["answers_enabled"] is (scenario != "disabled")
    assert "short_answer_matches" not in own.json()
    assert client.get(url, headers=login(ids["outsider"])).status_code == 404
    assert client.get(url + "/paper-file", headers=classmate).status_code == 404
    assert client.get(url + "/paper-file", headers=student).content == PDF

    if scenario in ("all_submitted", "disabled", "still_working"):
        second = start(classmate, "device-bbbb")
        assert "correct_answers" not in client.get(url, headers=student).json()
        if scenario != "still_working":
            submit(second, "review-second")
    if scenario in ("absent", "still_working"):
        with SessionLocal.begin() as db:
            db.get(Exam, exam_id).closes_at = center_local_now() - timedelta(minutes=1)

    opened = client.get(url, headers=student).json()
    if scenario in ("all_submitted", "absent"):
        assert opened["correct_answers"]["1.1"] == "B"
        assert opened["short_answer_matches"] == {"3.1": True}
        private_review = client.get(url, headers=student, params={"include_answers": False}).json()
        assert "correct_answers" not in private_review and "short_answer_matches" not in private_review
    else:
        assert "correct_answers" not in opened
        assert "short_answer_matches" not in opened
    if scenario == "still_working":
        with SessionLocal.begin() as db:
            db.get(ExamAttempt, second["attempt_id"]).deadline_at = center_local_now() - timedelta(minutes=1)
        with SessionLocal() as db:
            assert AttemptService(AttemptRepository(db)).sweep() >= 1
        assert client.get(url, headers=classmate).json()["score"] is not None
        assert client.get(url, headers=student).json()["correct_answers"]["1.1"] == "B"


def test_docx_exam_without_shuffle_shows_file_order_to_everyone(room, monkeypatch):
    client, ids = room
    block = {"kind": "text", "text": "Nội dung phương án", "ref": "", "latex": "", "needs_conversion": False}
    choices = {label: [{**block, "text": f"Phương án gốc {index}"}] for index, label in enumerate("ABCD", start=1)}
    questions = [
        {"number": number, "type": "multiple_choice", "answer": "B", "content": {"stem": [], "options": choices}}
        for number in range(1, 6)
    ]
    exam_id = publish_exam(client, ids, docx_sections=[{"title": "Trắc nghiệm", "questions": questions}],
                           shuffle_questions=False)
    # Cùng hai seed mà kỳ thi có đảo sẽ cho hai đề khác nhau (test bên dưới).
    seeds = iter((1, 2))
    monkeypatch.setattr("app.modules.exams.attempts.service.secrets.randbits", lambda _: next(seeds))
    papers = []
    for name, device in (("student", "device-aaaa"), ("classmate", "device-bbbb")):
        response = client.post(f"/student/exams/{exam_id}/start", headers=login(ids[name]), json={"device_id": device})
        assert response.status_code == 200, response.text
        papers.append(response.json()["paper"])
    assert papers[0] == papers[1]
    shown = papers[0]["sections"][0]["questions"]
    assert [q["id"] for q in shown] == ["1.1", "1.2", "1.3", "1.4", "1.5"]
    assert all(q["options"] == list("ABCD") and "option_labels" not in q for q in shown)


def test_docx_shuffle_is_stable_and_grades_original_option_ids(room, monkeypatch):
    client, ids = room
    block = {"kind": "text", "text": "Nội dung phương án", "ref": "", "latex": "", "needs_conversion": False}
    choices = {label: [{**block, "text": f"Phương án gốc {index}"}] for index, label in enumerate("ABCD", start=1)}
    tf_answers = {"a": True, "b": False, "c": True, "d": False}
    multiple_choice = [
        {"number": number, "type": "multiple_choice", "answer": "B", "content": {"stem": [], "options": choices}}
        for number in range(1, 5)
    ]
    multiple_choice[1]["content"] = {"stem": [], "options": {**choices, "D": [{**block, "text": "Cả A và B đều đúng"}]}}
    true_false = [
        {"number": number, "type": "true_false", "answer": tf_answers} for number in range(1, 4)
    ]
    exam_id = publish_exam(client, ids, docx_sections=[
        {"title": "Trắc nghiệm", "questions": multiple_choice},
        {"title": "Đúng/Sai", "questions": true_false},
        {"title": "Dữ kiện dùng chung cho câu 1 đến câu 2", "questions": multiple_choice[:2]},
    ])
    seeds = iter((1, 2))
    monkeypatch.setattr("app.modules.exams.attempts.service.secrets.randbits", lambda _: next(seeds))

    def start(name, device):
        response = client.post(f"/student/exams/{exam_id}/start", headers=login(ids[name]), json={"device_id": device})
        assert response.status_code == 200, response.text
        return response.json()

    first = start("student", "device-aaaa")
    classmate = start("classmate", "device-bbbb")
    assert first["paper"] != classmate["paper"]
    assert start("student", "device-aaaa")["paper"] == first["paper"]
    second_device = start("student", "device-cccc")
    assert second_device["takeover_required"] and second_device["paper"] == first["paper"]

    choice_section, tf_section, shared_section = [section["questions"] for section in first["paper"]["sections"]]
    assert [q["id"] for q in choice_section] == ["1.3", "1.2", "1.1", "1.4"]
    assert [q["number"] for q in choice_section] == [1, 2, 3, 4]
    assert [q["id"] for q in tf_section] == ["2.2", "2.3", "2.1"]
    assert all(q["statements"] == list("abcd") for q in tf_section)
    assert [q["id"] for q in shared_section] == ["3.1", "3.2"]

    by_id = {q["id"]: q for q in choice_section}
    assert by_id["1.2"]["options"] == list("ABCD") and "option_labels" not in by_id["1.2"]
    assert by_id["1.1"]["options"] == list("ADBC")
    assert by_id["1.1"]["option_labels"]["B"] == "C"
    assert by_id["1.1"]["content"]["options"]["B"][0]["text"] == "Phương án gốc 2"
    assert all("answer" not in q for q in choice_section + tf_section + shared_section)

    # Lượt đã tạo trước migration dùng phiên bản 0, dù seed đã được ghi từ trước.
    with SessionLocal.begin() as db:
        db.get(ExamAttempt, classmate["attempt_id"]).shuffle_version = 0
    old_sections = start("classmate", "device-bbbb")["paper"]["sections"]
    assert [q["id"] for q in old_sections[0]["questions"]] == ["1.1", "1.2", "1.3", "1.4"]

    answers = {q["id"]: "B" for q in choice_section + shared_section} | {q["id"]: tf_answers for q in tf_section}
    receipt = client.post(f"/student/exams/attempts/{first['attempt_id']}/submit", headers=bearer(first["attempt_token"]),
                          json={"epoch": 1, "request_id": "shuffle-submit", "answers": answers})
    assert receipt.status_code == 200, receipt.text
    reviewed = client.get(f"/student/exams/{exam_id}/review", headers=login(ids["student"]))
    assert reviewed.json()["paper"] == first["paper"] and reviewed.json()["answers"] == answers
    result_path = f"/teacher/exams/{exam_id}/attempts/{first['attempt_id']}/review"
    teacher_review = client.get(result_path, headers=login(ids["teacher"]))
    assert teacher_review.status_code == 200, teacher_review.text
    assert teacher_review.json()["paper"] == first["paper"] and teacher_review.json()["answers"] == answers
    assert client.get(result_path, headers=login(ids["other_teacher"])).status_code == 404
    assert client.get(result_path, headers=login(ids["student"])).status_code == 403
    assert client.get(f"/teacher/exams/{exam_id}/attempts/{classmate['attempt_id']}/review",
                      headers=login(ids["teacher"])).status_code == 404
    with Session(engine) as db:
        attempt = db.get(ExamAttempt, first["attempt_id"])
        assert attempt.score == attempt.max_score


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
    # Nút "Lấy lại": máy cũ đọc hạn giờ thấy quyền ghi đã sang số mới và khóa nhập ngay.
    seen = client.get(f"/student/exams/attempts/{first['attempt_id']}/timing", headers=bearer(first["attempt_token"]))
    assert seen.status_code == 200 and seen.json()["write_epoch"] == 2
    old = client.put(f"/student/exams/attempts/{first['attempt_id']}/answers", headers=bearer(first["attempt_token"]),
                     json={"epoch": 1, "base_version": 0, "answers": {"1.1": "A"}})
    assert old.status_code == 409 and old.json()["detail"]["code"] == "epoch_mismatch"

    # Giáo viên gia hạn 120 phút: lần lưu kế tiếp trả token mới có hạn đủ dài.
    from app.modules.exams.teacher.control.service import TeacherControlService
    with Session(engine) as db:
        TeacherControlService(AttemptService(AttemptRepository(db))).extend_attempt(
            first["attempt_id"], minutes=120, teacher_id=ids["teacher"], reason="Mất điện")
    saved = client.put(f"/student/exams/attempts/{first['attempt_id']}/answers", headers=bearer(taken["attempt_token"]),
                       json={"epoch": 2, "base_version": 0, "answers": {"1.1": "B"}})
    assert saved.status_code == 200 and saved.json()["attempt_token"] is not None


def test_timing_stream_is_private_and_recovers_after_individual_extension(room, monkeypatch):
    import json

    from app.modules.exams.student.room import router

    monkeypatch.setattr(router, "TIMING_TICKS", 1)
    client, ids = room
    exam_id = publish_exam(client, ids)

    def start(name):
        return client.post(f"/student/exams/{exam_id}/start", headers=login(ids[name]),
                           json={"device_id": f"device-{name}"}).json()

    first, other = start("student"), start("classmate")

    def url(state):
        return f"/student/exams/attempts/{state['attempt_id']}/timing/stream"

    def snapshot(state):
        result = client.get(url(state), headers=bearer(state["attempt_token"]))
        assert result.status_code == 200
        assert result.headers["cache-control"] == "no-store"
        return json.loads(result.text.removeprefix("data: "))

    assert client.get(url(first), headers=bearer(other["attempt_token"])).status_code == 403
    assert snapshot(first)["deadline_at"] == first["deadline_at"]
    response = client.post(f"/teacher/exams/{exam_id}/attempts/{first['attempt_id']}/extend",
                           headers=login(ids["teacher"]), json={"minutes": 5, "reason": "Gia hạn riêng"})
    assert response.status_code == 200
    resumed = snapshot(first)
    assert resumed["deadline_at"] == response.json()["deadline_at"]
    assert resumed["attempt_token"]
    assert snapshot(other)["deadline_at"] == other["deadline_at"]


@pytest.mark.parametrize("student_first", [True, False])
@pytest.mark.parametrize("grouped", [False, True])
def test_room_extension_and_first_entry_share_one_deadline(room, monkeypatch, student_first, grouped):
    from threading import Event

    from sqlalchemy import event

    from app.modules.exams.teacher.monitor.repository import MonitorRepository

    client, ids = room
    eid = publish_exam(client, ids, minutes_open=90, duration=90, opens_offset=-15)
    with SessionLocal() as db:
        old_close = db.get(Exam, eid).closes_at
    first_locked, other_started = Event(), Event()
    lock_window = AttemptRepository.lock_start_window
    extend_close = MonitorRepository.extend_exam_close

    def enter(repo, *args, **kwargs):
        if not student_first:
            other_started.set()
        window = lock_window(repo, *args, **kwargs)
        if student_first:
            first_locked.set()
            assert other_started.wait(5)
        return window

    def extend(repo, *args, **kwargs):
        if not student_first:
            first_locked.set()
            assert other_started.wait(5)
        return extend_close(repo, *args, **kwargs)

    def before_sql(conn, cursor, sql, params, context, many):
        # Release the student precisely when the teacher requests the exclusive exam lock.
        if student_first and (sql.startswith("UPDATE exams ") or ("FROM exams " in sql and "FOR UPDATE" in sql)):
            other_started.set()

    monkeypatch.setattr(AttemptRepository, "lock_start_window", enter)
    monkeypatch.setattr(MonitorRepository, "extend_exam_close", extend)
    event.listen(engine, "before_cursor_execute", before_sql)
    try:
        def start():
            if grouped:
                with SessionLocal() as db:
                    return AttemptService(AttemptRepository(db)).start_first_group(
                        eid, {ids["student"]: "device-a", ids["classmate"]: "device-b"},
                    )
            return client.post(f"/student/exams/{eid}/start", headers=login(ids["student"]), json={"device_id": "device-a"})

        def add_time():
            return client.post(f"/teacher/exams/{eid}/extend", headers=login(ids["teacher"]),
                               json={"minutes": 5, "reason": "Gia hạn phòng"})

        with ThreadPoolExecutor(max_workers=2) as pool:
            first = pool.submit(start if student_first else add_time)
            assert first_locked.wait(5)
            other = pool.submit(add_time if student_first else start)
            entry, extension = (first, other) if student_first else (other, first)
            entry, extension = entry.result(timeout=10), extension.result(timeout=10)
    finally:
        event.remove(engine, "before_cursor_execute", before_sql)

    if grouped:
        assert set(entry) == {ids["student"], ids["classmate"]}
    else:
        assert entry.status_code == 200
    assert extension.status_code == 200, extension.text
    count = 2 if grouped else 1
    assert extension.json()["extended_attempts"] == (count if student_first else 0)
    with SessionLocal() as db:
        attempts = db.scalars(select(ExamAttempt).where(ExamAttempt.exam_id == eid)).all()
        assert len(attempts) == count
        assert db.get(Exam, eid).closes_at == old_close + timedelta(minutes=5)
        for attempt in attempts:
            assert attempt.deadline_at == old_close + timedelta(minutes=5)
            logs = db.scalars(select(ExamAttemptEvent).where(
                ExamAttemptEvent.attempt_id == attempt.id, ExamAttemptEvent.type == "teacher_extend_exam",
            )).all()
            assert len(logs) == int(student_first)


def test_room_extension_busy_then_retry_does_not_double_apply(room):
    client, ids = room
    eid = publish_exam(client, ids)
    aid = start_attempt(client, ids, eid, "student")["attempt_id"]

    def extend():
        return client.post(f"/teacher/exams/{eid}/extend", headers=login(ids["teacher"]),
                           json={"minutes": 5, "reason": "Gia hạn phòng"})

    with SessionLocal.begin() as holder:
        old_deadline = holder.get(ExamAttempt, aid, with_for_update=True).deadline_at
        old_close = holder.get(Exam, eid).closes_at
        response = extend()
        assert response.status_code == 503
        assert response.json()["detail"]["code"] == "exam_extension_busy"
        assert holder.get(Exam, eid, with_for_update=True).closes_at == old_close
    assert extend().status_code == 200
    with SessionLocal() as db:
        assert db.get(Exam, eid).closes_at == old_close + timedelta(minutes=5)
        assert db.get(ExamAttempt, aid).deadline_at == old_deadline + timedelta(minutes=5)


def test_room_extension_rolls_back_deadlock_before_retry(room, monkeypatch):
    from sqlalchemy.exc import OperationalError

    from app.models.notification import Notification
    from app.modules.exams.teacher.control.service import TeacherControlService

    client, ids = room
    eid = publish_exam(client, ids)
    aid = start_attempt(client, ids, eid, "student")["attempt_id"]
    with SessionLocal() as db:
        old_deadline = db.get(ExamAttempt, aid).deadline_at
        old_close = db.get(Exam, eid).closes_at
    calls = []
    log = TeacherControlService._log

    def fail_once(service, *args, **kwargs):
        log(service, *args, **kwargs)
        service.db.flush()
        calls.append(1)
        if len(calls) == 1:
            raise OperationalError("insert", {}, Exception(1213, "simulated deadlock"))

    monkeypatch.setattr(TeacherControlService, "_log", fail_once)
    response = client.post(f"/teacher/exams/{eid}/extend", headers=login(ids["teacher"]),
                           json={"minutes": 5, "reason": "Gia hạn phòng"})
    assert response.status_code == 200 and len(calls) == 2
    with SessionLocal() as db:
        assert db.get(Exam, eid).closes_at == old_close + timedelta(minutes=5)
        assert db.get(ExamAttempt, aid).deadline_at == old_deadline + timedelta(minutes=5)
        assert db.scalars(select(ExamAttemptEvent).where(
            ExamAttemptEvent.attempt_id == aid, ExamAttemptEvent.type == "teacher_extend_exam",
        )).one()
        assert db.scalars(select(Notification).where(
            Notification.user_id == ids["student"], Notification.title == "Gia hạn phòng thi",
        )).one()


def test_teacher_control_snapshot_on_reconnect_and_fallback(room, monkeypatch):
    import json

    from app.modules.exams.student.room import router

    monkeypatch.setattr(router, "TIMING_TICKS", 1)
    client, ids = room
    exam_id = publish_exam(client, ids)
    teacher = login(ids["teacher"])
    base = f"/teacher/exams/{exam_id}"
    body = {"reason": "Kiểm tra thu bài"}

    def start(name):
        return client.post(f"/student/exams/{exam_id}/start", headers=login(ids[name]),
                           json={"device_id": f"device-{name}"}).json()

    def check(state, expected):
        url = f"/student/exams/attempts/{state['attempt_id']}/timing"
        token = bearer(state["attempt_token"])
        assert client.get(url, headers=token).status_code == 403
        assert client.get(url + "?include_control=true", headers=token).json() == expected
        stream = client.get(url + "/stream", headers=token)
        assert json.loads(stream.text.removeprefix("data: ")) == expected

    first, second = start("student"), start("classmate")
    result = client.post(f"{base}/attempts/{first['attempt_id']}/force-submit", headers=teacher, json=body)
    assert result.status_code == 200
    check(first, {"action": "force_submitted", "receipt_code": result.json()["receipt_code"]})
    assert client.get(f"/student/exams/attempts/{second['attempt_id']}/timing/stream",
                      headers=bearer(first["attempt_token"])).status_code == 403
    assert client.post(f"{base}/cancel", headers=teacher, json=body).status_code == 200
    check(second, {"action": "cancelled", "receipt_code": None})


def test_idle_attempt_can_read_individual_and_room_extensions_without_writing_answers(room):
    client, ids = room
    exam_id = publish_exam(client, ids)
    teacher = login(ids["teacher"])
    state = client.post(f"/student/exams/{exam_id}/start", headers=login(ids["student"]),
                        json={"device_id": "device-idle"}).json()
    attempt_id = state["attempt_id"]
    timing_url = f"/student/exams/attempts/{attempt_id}/timing"
    token = bearer(state["attempt_token"])
    initial = client.get(timing_url, headers=token)
    assert initial.status_code == 200
    assert initial.headers["Cache-Control"] == "private, no-store"
    assert initial.json()["deadline_at"] == state["deadline_at"]
    assert initial.json()["attempt_token"] is None
    assert client.get(f"/student/exams/attempts/{attempt_id + 1}/timing", headers=token).status_code == 403
    assert client.get(timing_url, headers=login(ids["classmate"])).status_code == 403

    body = {"minutes": 10, "reason": "Kiểm tra gia hạn"}
    individual = client.post(f"/teacher/exams/{exam_id}/attempts/{attempt_id}/extend", headers=teacher, json=body)
    assert individual.status_code == 200, individual.text
    refreshed = client.get(timing_url, headers=token)
    assert refreshed.status_code == 200
    assert refreshed.json()["deadline_at"] == individual.json()["deadline_at"]
    renewed = bearer(refreshed.json()["attempt_token"])
    assert client.get(timing_url, headers=renewed).json()["attempt_token"] is None

    extended = client.post(f"/teacher/exams/{exam_id}/extend", headers=teacher, json=body)
    assert extended.status_code == 200, extended.text
    room_timing = client.get(timing_url, headers=renewed).json()
    assert room_timing["deadline_at"] > refreshed.json()["deadline_at"]
    assert room_timing["attempt_token"]
    with SessionLocal() as db:
        attempt = db.get(ExamAttempt, attempt_id)
        assert attempt.answers == {} and attempt.answers_version == 0

    assert client.post(f"/teacher/exams/{exam_id}/cancel", headers=teacher, json={"reason": "Kiểm tra hủy"}).status_code == 200
    assert client.get(timing_url, headers=renewed).status_code == 403


def test_sweeper_closes_abandoned_attempts_and_a_late_submit_is_kept_aside(room, monkeypatch, tmp_path):
    from scripts import sweep_attempts

    from app.core import changes

    client, ids = room
    monkeypatch.setattr(changes, "_directory", lambda: tmp_path)
    monkeypatch.setattr(sweep_attempts, "get_session_factory", lambda: lambda: Session(engine))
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

    revisions = {"exams", "monitor", "reports"}
    before = changes._versions(revisions)
    assert sweep_attempts.sweep_once() == 1
    after = changes._versions(revisions)
    assert all(before[topic] != after[topic] for topic in revisions)
    assert sweep_attempts.sweep_once() == 0
    assert changes._versions(revisions) == after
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

    assert "reviews" not in client.get("/teacher/dashboard/tasks", headers=teacher).json()
    from app.modules.notifications.teacher import due_teacher_notices
    for _ in range(2):
        with SessionLocal.begin() as db:
            due_teacher_notices(db, center_local_now())
    for receiver, count in ((teacher, 1), (other, 0), (student, 0)):
        notices = notification_history(client, receiver)
        assert sum(n["title"] == "Bài nộp muộn chờ duyệt" for n in notices) == count
    item = pending[0]
    assert (item["official_count"], item["late_count"], item["changed_count"]) == (1, 3, 2)
    assert not item["in_progress"] and item["attempt_no"] == 1
    stale = client.post(f"/teacher/exams/{exam_id}/late-submissions/{item['late_id']}/decision",
                        headers=teacher, json={"accept": True, "reason": "Bản cũ", "official_digest": "0" * 64})
    assert stale.status_code == 409
    decided = client.post(f"/teacher/exams/{exam_id}/late-submissions/{pending[0]['late_id']}/decision",
                          headers=teacher, json={"accept": True, "official_digest": item["official_digest"],
                                                 "reason": "Mất mạng lúc nộp, có xác nhận của lớp"})
    assert decided.status_code == 200 and decided.json()["receipt_code"] == receipt
    assert "reviews" not in client.get("/teacher/dashboard/tasks", headers=other).json()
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
    results = client.get(f"/teacher/exams/{exam_id}/results", headers=teacher).json()
    assert [(row["attempt_id"], row["attempt_no"]) for row in results] == [(attempt_id, 1)]
    assert client.get(f"/teacher/exams/{exam_id}/results", headers=other).status_code == 404
    grade_csv = client.get(f"/teacher/exams/{exam_id}/results.csv?submitted_only=true", headers=teacher)
    assert grade_csv.status_code == 200 and len(grade_csv.content.decode("utf-8-sig").splitlines()) == 2

    # Điểm cá nhân vẫn có sau chấm, nhưng không thể công bố chung khi phòng còn mở.
    assert client.put(f"/teacher/exams/{exam_id}/results-visibility", headers=teacher,
                      json={"visible_at": (center_local_now() - timedelta(minutes=1)).isoformat()}).status_code == 409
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


def test_legacy_results_visibility_obeys_room_and_attempt_boundaries(room):
    from app.models.notification import Notification

    client, ids = room
    eid = publish_exam(client, ids, show_correct_answers=True)
    path = f"/teacher/exams/{eid}"
    teacher = login(ids["teacher"])
    past = center_local_now().replace(microsecond=0) - timedelta(hours=1)
    due = past + timedelta(hours=5)

    def visibility(at):
        return client.put(path + "/results-visibility", headers=teacher, json={"visible_at": at.isoformat()})

    def notices(db):
        return list(db.scalars(select(Notification.id).where(
            Notification.user_id.in_([ids["student"], ids["classmate"]]),
            Notification.title == "Đã công bố kết quả",
        )))

    assert visibility(due).status_code == 200
    assert visibility(past).status_code == 409  # still open, even with no attempts
    first = start_attempt(client, ids, eid, "student")
    second = start_attempt(client, ids, eid, "classmate")
    assert submit_attempt(client, first, "personal-score-01").json()["score"] is not None
    with SessionLocal.begin() as db:
        exam = db.get(Exam, eid)
        exam.closes_at = center_local_now() - timedelta(seconds=2)
        version = exam.version
    assert visibility(past).status_code == 409
    assert client.post(path + "/release-results", headers=teacher).status_code == 409
    assert client.post(path + "/extend", headers=teacher, json={"minutes": 5, "reason": "Thêm giờ"}).status_code == 409
    with SessionLocal() as db:
        exam = db.get(Exam, eid)
        assert exam.results_visible_at is None and exam.results_scheduled_at == due
        assert exam.version == version and not notices(db)
    assert submit_attempt(client, second, "personal-score-02").status_code == 200
    with ThreadPoolExecutor(max_workers=2) as pool:
        legacy = pool.submit(visibility, past)
        current = pool.submit(client.post, path + "/release-results", headers=teacher)
        assert [response.result(timeout=10).status_code for response in (legacy, current)] == [200, 200]
    assert visibility(past).status_code == 200
    with SessionLocal() as db:
        exam = db.get(Exam, eid)
        assert exam.closes_at <= exam.results_visible_at <= center_local_now()
        assert exam.version == version + 1 and exam.results_scheduled_at is None
        assert len(notices(db)) == 2
    assert client.put(path + "/results-visibility", headers=teacher, json={"visible_at": None}).status_code == 200
    with SessionLocal() as db:
        assert db.get(Exam, eid).results_visible_at is None
        assert len(notices(db)) == 2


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
    results = client.get(f"/teacher/exams/{exam_id}/results", headers=teacher).json()
    assert [result["attempt_no"] for result in results] == [1, 2]
    assert [result["is_current"] for result in results] == [False, True]
    assert {result["student_id"] for result in results} == {ids["student"]}


def test_exam_assignment_reminder_is_private_and_idempotent(room):
    from app.modules.notifications.student import due_notices
    client, ids = room
    exam_id = publish_exam(client, ids, opens_offset=20)
    for _ in range(2):
        with SessionLocal.begin() as db:
            due_notices(db, center_local_now())
    for role in ("student", "classmate", "outsider"):
        items = notification_history(client, login(ids[role]))
        related = [item["title"].split(" lúc ")[0] for item in items if item["href"] == f"/student-exams#exam-{exam_id}"]
        assert related == ([] if role == "outsider" else ["Sắp thi", "Kỳ thi mới"])


def test_live_materials_follow_library_permissions(room):
    client, ids = room
    student = login(ids["student"])
    path = "/student/live-reads?part=materials&part=exams"
    grouped = client.get(path, headers=student)
    assert grouped.status_code == 200
    assert grouped.json()["materials"] == client.get("/student/materials", headers=student).json()
    assert client.get(path, headers=login(ids["teacher"])).status_code == 403


def test_concurrent_material_groups_remain_unique_and_fresh(room):
    from threading import Barrier

    from app.modules.notifications.repository import NotificationRepository
    from app.modules.notifications.router import _histories

    _, ids = room
    students = {ids["student"], ids["classmate"]}
    start = Barrier(2)

    def upload(i):
        with SessionLocal.begin() as db:
            repo = NotificationRepository(db)
            start.wait(timeout=10)
            repo.student_messages(students, "materials", "Files", str(i), "/student-materials",
                                  center_local_now(), "files:12:8:doc:test", grouped="Multiple files")

    with ThreadPoolExecutor(max_workers=2) as pool:
        list(pool.map(upload, [1, 2]))
        first = _histories(SessionLocal, students, None)
        list(pool.map(upload, [3, 4]))
    latest = _histories(SessionLocal, students, None)
    for uid in students:
        assert len(first[uid].items) == len(latest[uid].items) == 1
        assert latest[uid].items[0].id > first[uid].items[0].id
        assert first[uid].items[0].body == latest[uid].items[0].body == "Multiple files"


def test_lobby_pdf_requires_matching_live_attempt(room):
    import gzip
    from base64 import b64decode

    from cryptography.hazmat.primitives.ciphers.aead import AESGCM

    from app.modules.exams.student.room.router import _release_keys

    client, ids = room
    exam = publish_exam(client, ids, opens_offset=5)
    url = f"/student/exams/{exam}/lobby/pdf"
    student = login(ids["student"])
    assert client.get(url, headers=login(ids["outsider"])).status_code == 204
    sealed = client.get(url, headers=student)
    assert sealed.status_code == 200 and sealed.headers["cache-control"] == "private, no-store"
    data = sealed.content
    assert PDF not in data and data != client.get(url, headers=student).content
    start = f"/student/exams/{exam}/start"
    body = {"device_id": "device-student", "has_lobby_pdf": True}
    assert client.post(start, headers=student, json=body).status_code == 403
    with SessionLocal.begin() as db:
        assert db.scalar(select(ExamAttempt).where(ExamAttempt.exam_id == exam)) is None
        db.get(Exam, exam).opens_at = center_local_now() - timedelta(seconds=1)
    assert client.get(url, headers=student).status_code == 204
    assert client.post(start, headers=login(ids["outsider"]), json=body).status_code == 403
    response = client.post(start, headers=student, json=body)
    assert response.status_code == 200 and response.headers["cache-control"] == "private, no-store"
    attempt = response.json()
    key = b64decode(attempt["lobby_pdf_key"])
    assert gzip.decompress(AESGCM(key).decrypt(data[:12], data[12:], None)) == PDF
    pairs = {(ids["student"], attempt["attempt_id"]), (ids["classmate"], attempt["attempt_id"])}
    assert _release_keys(SessionLocal, pairs, exam + 1) == {}
    assert len(_release_keys(SessionLocal, pairs, exam)) == 1
    assert "lobby_pdf_key" not in start_attempt(client, ids, exam, "classmate")
    second = client.post(start, headers=student, json={**body, "device_id": "device-other"}).json()
    assert second["takeover_required"] and "lobby_pdf_key" not in second
    assert submit_attempt(client, attempt, str(uuid.uuid4())).status_code == 200
    assert "lobby_pdf_key" not in client.post(start, headers=student, json=body).json()
    assert _release_keys(SessionLocal, pairs, exam) == {}


def test_lobby_pdf_skips_changed_or_oversized_source(room, monkeypatch):
    from app.modules.exams.student.room import lobby_pdf

    client, ids = room
    exam = publish_exam(client, ids, opens_offset=5)
    url = f"/student/exams/{exam}/lobby/pdf"
    headers = login(ids["student"])
    with SessionLocal() as db:
        paper = db.get(ExamPaper, db.get(Exam, exam).paper_id)
        source = db.get(ExamSourceFile, paper.source_file_id)
        path = settings.exam_source_storage_root / source.storage_path
    with monkeypatch.context() as patch:
        patch.setattr(lobby_pdf, "MAX_BYTES", len(PDF) - 1)
        assert client.get(url, headers=headers).status_code == 204
    path.write_bytes(PDF + b"changed")
    assert client.get(url, headers=headers).status_code == 204


@pytest.mark.parametrize("event", ["expired", "cancelled", "locked"])
def test_lobby_key_rechecks_access_after_start(room, event):
    from app.modules.exams.student.room.router import _release_keys

    client, ids = room
    exam = publish_exam(client, ids)
    attempt_id = start_attempt(client, ids, exam, "student")["attempt_id"]
    pairs = {(ids["student"], attempt_id)}
    assert _release_keys(SessionLocal, pairs, exam)
    with SessionLocal.begin() as db:
        if event == "expired":
            attempt = db.get(ExamAttempt, attempt_id)
            attempt.started_at = center_local_now() - timedelta(minutes=3)
            attempt.deadline_at = center_local_now() - timedelta(seconds=1)
        elif event == "cancelled":
            db.get(Exam, exam).status = "cancelled"
        else:
            db.get(User, ids["student"]).is_active = False
    assert _release_keys(SessionLocal, pairs, exam) == {}


def test_same_paper_two_rooms_independent_grading_and_competing_edits(room):
    client, ids = room
    teacher = login(ids["teacher"])
    first = publish_exam(client, ids, show_correct_answers=True)
    paper, version = paper_of(first)
    now = center_local_now().replace(microsecond=0)
    draft = client.post("/teacher/exams", headers=teacher, json={
        "title": "Thi lại", "paper_id": paper, "opens_at": (now - timedelta(minutes=5)).isoformat(),
        "closes_at": (now + timedelta(hours=2)).isoformat(), "duration_minutes": 90,
        "audience": {"student_ids": [ids["student"]]}})
    second = draft.json()["exam_id"]
    base = f"/teacher/exams/{second}"
    current = client.get(base, headers=teacher).json()["version"]
    response = client.post(base + "/publish", headers=teacher, json={"version": current})
    assert response.status_code == 200, response.text
    for i, eid in enumerate((first, second)):
        attempt = start_attempt(client, ids, eid, "student")
        assert submit_attempt(client, attempt, f"shared-paper-{i}").status_code == 200
    with SessionLocal.begin() as db:
        db.get(Exam, first).closes_at = now - timedelta(seconds=1)
    urls = [f"/teacher/exams/{eid}/answer-key" for eid in (first, second)]
    with ThreadPoolExecutor(max_workers=2) as pool:
        responses = list(pool.map(lambda answer: client.put(urls[0], headers=teacher, json={
            "version": version, "answers": {"1.1": answer}}), ["A", "C"]))
    assert sorted(r.status_code for r in responses) == [200, 409], [r.text for r in responses]
    assert next(r.json() for r in responses if r.is_success)["regraded"] == 1
    assert client.get(urls[1], headers=teacher).json()["answers"]["1.1"] == "B"
    updated = client.get(urls[0], headers=teacher).json()["answers"]["1.1"]
    review = client.get(f"/student/exams/{first}/review", headers=login(ids["student"]))
    assert review.json()["correct_answers"]["1.1"] == updated
    with SessionLocal() as db:
        one, two = [db.scalars(select(ExamAttempt).where(ExamAttempt.exam_id == eid)).one()
                    for eid in (first, second)]
        assert one.score < two.score == two.max_score
        assert db.get(ExamAnswerKey, paper).key["1.1"]["correct"] == "B"
        assert not db.scalar(select(ExamGradeHistory).where(
            ExamGradeHistory.attempt_id == two.id, ExamGradeHistory.reason == "answer_key_changed"))
