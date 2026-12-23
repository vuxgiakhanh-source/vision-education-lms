from datetime import datetime, timedelta
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import sessionmaker

from app.core import clock
from app.core.enums.user_role import UserRole
from app.core.security import create_access_token
from app.database.database import get_session_factory
from app.main import app
from app.models.classroom import Class
from app.models.exam import Exam, ExamParticipant
from app.models.exam_attempt import ExamAttempt
from app.models.exam_paper import ExamAnswerKey, ExamPaper
from app.models.practice import PracticeAttempt, PracticeQuestionEvent
from app.models.student import Student
from app.models.user import User
from app.modules.practice.student.repository import StudentPracticeRepository
from app.modules.practice.student.service import StudentPracticeService

URL = "/student/practice/papers"
NOW = datetime(2027, 3, 10, 9)
PAST = NOW - timedelta(days=3)
TEACHER, STUDENT, WITHDRAWN, NO_PROFILE, OTHER = 1, 2, 3, 4, 5
GRADE_12, GRADE_11 = 1, 2
STRUCTURE = {"sections": [
    {"title": "PHẦN I", "questions": [{"id": "1", "number": 1, "type": "multiple_choice"},
                                      {"id": "2", "number": 2, "type": "multiple_choice"}]},
    {"title": "PHẦN II", "questions": [{"id": "3", "number": 3, "type": "true_false"}]},
]}


def auth(uid):
    return {"Authorization": "Bearer " + create_access_token({"id": uid}, timedelta(minutes=5))}


def add_paper(db, paper_id, title, *, visibility="bank", status="locked", created_by=TEACHER):
    db.add(ExamPaper(id=paper_id, created_by=created_by, title=title, kind="pdf", structure=STRUCTURE,
                     structure_hash="0" * 64, status=status, visibility=visibility, created_at=PAST))
    db.add(ExamAnswerKey(paper_id=paper_id, key={"1": "A", "2": "B", "3": "correct"}, scoring={}))


def add_exam(db, exam_id, paper_id, *, status="published", opens_at=PAST, closes_at=PAST + timedelta(hours=2),
             results_visible_at=PAST + timedelta(hours=3), class_id=GRADE_12, duration=45, discarded_at=None):
    db.add(Exam(id=exam_id, paper_id=paper_id, created_by=TEACHER, title=f"Kỳ thi {exam_id}", status=status,
                opens_at=opens_at, closes_at=closes_at, duration_minutes=duration,
                results_visible_at=results_visible_at, created_at=PAST - timedelta(days=1),
                discarded_at=discarded_at))
    db.flush()
    if class_id is not None:
        db.add(ExamParticipant(exam_id=exam_id, student_id=OTHER, added_via="class", class_id=class_id))


@pytest.fixture
def api(sqlite_engine, monkeypatch):
    factory = sessionmaker(bind=sqlite_engine)
    with factory.begin() as db:
        for uid in range(1, 6):
            db.add(User(id=uid, full_name=f"Người {uid}", phone_number=str(uid), hashed_password="unused",
                        role=UserRole.TEACHER if uid == TEACHER else UserRole.STUDENT, must_change_password=False))
        db.flush()
        db.add_all([Student(user_id=STUDENT, grade=12), Student(user_id=WITHDRAWN, grade=12, withdrawn_at=PAST),
                    Student(user_id=OTHER, grade=12)])
        db.add_all([Class(id=GRADE_12, name="12A", grade=12, starts_at=PAST - timedelta(days=90)),
                    Class(id=GRADE_11, name="11A", grade=11, starts_at=PAST - timedelta(days=90))])
        db.flush()

        # A: kỳ thi mở ngày mai.
        add_paper(db, 1, "A")
        add_exam(db, 1, 1, opens_at=NOW + timedelta(days=1), closes_at=NOW + timedelta(days=1, hours=2),
                 results_visible_at=None)
        # B: đề riêng của kỳ thi và đề chưa khóa.
        add_paper(db, 2, "B riêng", visibility="private")
        add_exam(db, 2, 2)
        add_paper(db, 9, "B nháp", status="draft")
        add_exam(db, 9, 9)
        # C: thi ở lớp 12, đã đóng, đã công bố điểm. Kỳ thi cũ hơn dùng thời lượng khác.
        add_paper(db, 3, "C")
        add_exam(db, 30, 3, opens_at=PAST - timedelta(days=30), closes_at=PAST - timedelta(days=30, hours=-2),
                 results_visible_at=PAST - timedelta(days=29), duration=90)
        add_exam(db, 3, 3, closes_at=PAST + timedelta(hours=4), results_visible_at=PAST + timedelta(hours=5), duration=50)
        # D: chỉ thi ở lớp 11.
        add_paper(db, 4, "D")
        add_exam(db, 4, 4, class_id=GRADE_11)
        # E: như C, cô đang soạn kỳ thi mới dùng lại đề. Bản nháp đã bỏ thì không tính.
        add_paper(db, 5, "E")
        add_exam(db, 5, 5)
        add_exam(db, 50, 5, status="draft", opens_at=None, closes_at=None, results_visible_at=None, duration=None,
                 class_id=None)
        # F: như C nhưng chưa công bố điểm.
        add_paper(db, 6, "F")
        add_exam(db, 6, 6, results_visible_at=None)
        # G: như C nhưng còn một lượt cô mở thêm đang làm.
        add_paper(db, 7, "G")
        add_exam(db, 7, 7)
        db.add(ExamAttempt(exam_id=7, student_id=OTHER, attempt_no=2, started_at=NOW - timedelta(minutes=5),
                           deadline_at=NOW + timedelta(minutes=40), status="in_progress", answers={}))
        # H: như C, thêm một kỳ thi đã hủy mở ngày mai và một bản nháp đã bỏ.
        add_paper(db, 8, "H")
        add_exam(db, 8, 8, duration=60)
        add_exam(db, 80, 8, status="cancelled", opens_at=NOW + timedelta(days=1),
                 closes_at=NOW + timedelta(days=1, hours=2), results_visible_at=None)
        add_exam(db, 81, 8, status="draft", opens_at=None, closes_at=None, results_visible_at=None, duration=None,
                 class_id=None, discarded_at=PAST)
        # I: như C nhưng người tạo đề không phải giáo viên.
        add_paper(db, 10, "I", created_by=OTHER)
        add_exam(db, 10, 10)
        # K: thi ở lớp 11; kỳ thi lớp 12 đã hủy không tính là từng thi ở khối 12.
        add_paper(db, 11, "K")
        add_exam(db, 11, 11, class_id=GRADE_11)
        add_exam(db, 110, 11, status="cancelled")
    monkeypatch.setattr(clock, "center_local_now", lambda: NOW)
    monkeypatch.setitem(app.dependency_overrides, get_session_factory, lambda: factory)
    with TestClient(app) as client:
        yield client


def test_only_finished_grade_papers_are_listed(api):
    response = api.get(URL, headers=auth(STUDENT))

    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    body = response.json()
    assert body["grade"] == 12
    # C có kỳ thi đóng muộn hơn H nên đứng trước.
    assert [paper["title"] for paper in body["papers"]] == ["C", "H"]
    c = next(paper for paper in body["papers"] if paper["title"] == "C")
    assert c == {"id": 3, "title": "C", "kind": "pdf", "question_count": 3, "duration_minutes": 50, "status": "unattempted"}


def test_student_papers_follow_bank_grade_and_category_on_edit_and_clear(api):
    factory = app.dependency_overrides[get_session_factory]()
    with factory.begin() as db:
        exam = db.get(Exam, 8)
        exam.kind = "practice"
        exam.practice_grade = 12
        exam.practice_tags = ["Thẻ cũ"]
        db.add(ExamParticipant(exam_id=8, student_id=STUDENT, added_via="class", class_id=GRADE_12))
        add_paper(db, 100, "Tự tạo", created_by=STUDENT)
    categories = "/teacher/exam-bank/categories"
    version = api.get(categories, headers=auth(TEACHER)).json()["version"]
    assert api.put(categories, headers=auth(TEACHER), json=dict(version=version, name="Đề riêng của cô")).is_success
    for pid in (3, 8):
        previous = None
        for grade, category in ((11, "Tổng ôn"), (10, "Đề riêng của cô"), (None, None)):
            labels = dict(grade=grade, category=category, areas=[]) if category else None
            result = api.put(f"/teacher/exam-bank/papers/{pid}/labels", headers=auth(TEACHER),
                             json=dict(previous=previous, labels=labels))
            assert result.is_success, result.text
            previous = labels
            papers = {p["id"]: p for p in api.get(URL, headers=auth(STUDENT)).json()["papers"]}
            assert papers[pid].get("grade") == grade
            assert papers[pid].get("category") == category
            assert "grade" not in papers[100] and "category" not in papers[100]
            assert "bank_labels" not in papers[pid]
            if pid == 8:
                assert papers[pid]["chapters"] == ["Thẻ cũ"]


def test_bank_grade_changes_filter_metadata_but_not_practice_access(api):
    factory = app.dependency_overrides[get_session_factory]()
    with factory.begin() as db:
        db.get(Student, OTHER).grade = 11
        paper = db.get(ExamPaper, 3)
        paper.practice_grade = 12
        paper.bank_labels = {"grade": 11, "category": "Tổng ôn"}
    allowed = api.get(URL, headers=auth(STUDENT)).json()
    assert allowed["grade"] == 12
    assert next(p for p in allowed["papers"] if p["id"] == 3)["grade"] == 11
    assert 3 not in {p["id"] for p in api.get(URL, headers=auth(OTHER)).json()["papers"]}
    assert api.post(URL + "/3/attempts", headers=auth(OTHER)).status_code == 404
    assert api.post(URL + "/3/attempts", headers=auth(STUDENT)).is_success


def test_response_never_carries_structure_or_answer_key(api):
    text = api.get(URL, headers=auth(STUDENT)).text.lower()

    for word in ("structure", "key", "correct", "sections", "multiple_choice"):
        assert word not in text


def test_batched_libraries_keep_private_papers_statuses_and_labels_per_student(api):
    factory = app.dependency_overrides[get_session_factory]()
    with factory.begin() as db:
        add_paper(db, 100, "Đề riêng", created_by=STUDENT)
        db.add(PracticeAttempt(
            student_id=STUDENT, paper_id=3, paper_title="C", question_count=3, duration_minutes=50,
            started_at=NOW, deadline_at=NOW + timedelta(minutes=50),
            status="in_progress", open_key=1, answers={}, answers_version=0,
        ))
        for uid, chapter in [(STUDENT, "Hàm số"), (OTHER, "Đạo hàm")]:
            db.add(PracticeQuestionEvent(
                student_id=uid, paper_id=3, question_id="1", action="tag", created_at=NOW,
                client_key=str(uuid4()), data={"chapter": chapter},
            ))

    with factory() as db:
        group = StudentPracticeService(StudentPracticeRepository(db)).libraries({STUDENT, OTHER})
    result = {uid: {paper["id"]: paper for paper in api.get(URL, headers=auth(uid)).json()["papers"]}
              for uid in (STUDENT, OTHER)}
    assert {uid: {paper.id: paper.model_dump() for paper in library.papers}
            for uid, library in group.items()} == result
    assert result[STUDENT][3]["chapters"] == ["Hàm số"]
    assert result[STUDENT][3]["status"] == "in-progress"
    assert result[STUDENT][100]["owner"] == "student"
    assert result[OTHER][3]["chapters"] == ["Đạo hàm"]
    assert result[OTHER][3]["status"] == "unattempted"
    assert 100 not in result[OTHER]


def test_teacher_is_rejected(api):
    assert api.get(URL, headers=auth(TEACHER)).status_code == 403


def test_live_reads_match_existing_views_and_omit_a_different_students_attempt(api):
    factory = app.dependency_overrides[get_session_factory]()
    with factory.begin() as db:
        attempt = PracticeAttempt(
            student_id=STUDENT, paper_id=3, paper_title="C", question_count=3, duration_minutes=50,
            started_at=NOW, deadline_at=NOW + timedelta(minutes=50),
            status="in_progress", open_key=1, answers={"1": "B"}, answers_version=1,
        )
        db.add(attempt)
        db.flush()
        attempt_id = attempt.id
    routes = {
        "exams": "/student/exams",
        "leaderboard": "/student/exams/leaderboard",
        "statistics": "/student/exams/statistics",
        "papers": URL,
        "history": "/student/practice/history",
        "practice_attempt": f"/student/practice/attempts/{attempt_id}",
    }
    query = [("part", name) for name in routes] + [("attempt_id", attempt_id)]
    path = "/student/live-reads"
    response = api.get(path, params=query, headers=auth(STUDENT))
    assert response.status_code == 200
    assert response.headers["cache-control"] == "private, no-store"
    expected = {key: api.get(url, headers=auth(STUDENT)).json() for key, url in routes.items()}
    assert response.json() == expected
    assert "practice_attempt" not in api.get(path, params=query, headers=auth(OTHER)).json()
    assert api.get(path, params=query, headers=auth(TEACHER)).status_code == 403
    assert api.get(path, params={"part": "practice_attempt"}, headers=auth(STUDENT)).status_code == 422


@pytest.mark.parametrize("uid", [WITHDRAWN, NO_PROFILE])
def test_student_without_current_grade_gets_empty_list(api, uid):
    assert api.get(URL, headers=auth(uid)).json() == {"grade": None, "papers": []}
    snapshot = api.get("/student/live-reads?part=papers&part=history", headers=auth(uid))
    assert snapshot.json() == {"papers": {"grade": None, "papers": []}, "history": []}


def test_paper_opens_once_results_are_published(api, monkeypatch):
    # F công bố điểm sau 1 giờ nữa: trước đó ẩn, sau đó hiện.
    factory = app.dependency_overrides[get_session_factory]()
    with factory.begin() as db:
        db.get(Exam, 6).results_visible_at = NOW + timedelta(hours=1)
    assert "F" not in [p["title"] for p in api.get(URL, headers=auth(STUDENT)).json()["papers"]]

    monkeypatch.setattr(clock, "center_local_now", lambda: NOW + timedelta(hours=2))
    assert "F" in [p["title"] for p in api.get(URL, headers=auth(STUDENT)).json()["papers"]]


def titles(api):
    return [paper["title"] for paper in api.get(URL, headers=auth(STUDENT)).json()["papers"]]


def test_paper_hidden_while_another_exam_with_it_is_still_open(api):
    # Cô có thể đặt giờ công bố điểm trước giờ đóng: kỳ thi vẫn đang mở thì đề chưa được luyện.
    with app.dependency_overrides[get_session_factory]().begin() as db:
        add_exam(db, 31, 3, opens_at=NOW - timedelta(hours=1), closes_at=NOW + timedelta(hours=1),
                 results_visible_at=PAST)
    assert "C" not in titles(api)


def test_paper_hidden_while_an_attempt_on_another_finished_exam_is_in_progress(api):
    with app.dependency_overrides[get_session_factory]().begin() as db:
        add_exam(db, 32, 3)
        db.add(ExamAttempt(exam_id=32, student_id=OTHER, attempt_no=2, started_at=NOW - timedelta(minutes=5),
                           deadline_at=NOW + timedelta(minutes=40), status="in_progress", answers={}))
    assert "C" not in titles(api)


def test_student_edits_own_paper_labels_only(api):
    # Lát 3.4: em sửa Khối và Loại đề của đề mình; không đụng đề của cô hay bạn khác.
    factory = app.dependency_overrides[get_session_factory]()
    with factory.begin() as db:
        add_paper(db, 100, "Đề của em", created_by=STUDENT)
        add_paper(db, 101, "Đề của bạn", created_by=OTHER)
    url = URL + "/100/labels"
    labels = {"grade": 11, "category": "Tổng ôn"}
    assert "Tổng ôn" in api.get("/student/practice/categories", headers=auth(STUDENT)).json()
    for _ in range(2):  # Gửi lại cùng yêu cầu nhận kết quả cũ.
        assert api.put(url, headers=auth(STUDENT), json={"previous": None, "labels": labels}).status_code == 204
    paper = next(p for p in api.get(URL, headers=auth(STUDENT)).json()["papers"] if p["id"] == 100)
    assert (paper.get("grade"), paper.get("category")) == (11, "Tổng ôn")
    assert api.put(url, headers=auth(STUDENT), json={"previous": None, "labels": {"grade": 12}}).status_code == 409
    assert api.put(url, headers=auth(STUDENT), json={"previous": labels, "labels": {"category": "Không có"}}).status_code == 409
    assert api.put(url, headers=auth(STUDENT), json={"previous": labels, "labels": {"grade": 9}}).status_code == 422
    assert api.put(url, headers=auth(STUDENT), json={"previous": labels, "labels": {"grade": 12}}).status_code == 204
    for pid, owner in ((101, STUDENT), (3, STUDENT), (100, OTHER)):
        assert api.put(f"{URL}/{pid}/labels", headers=auth(owner), json={"previous": None, "labels": labels}).status_code == 404
    assert api.put(url, headers=auth(TEACHER), json={"previous": None, "labels": labels}).status_code == 403
    assert api.put(url, headers=auth(STUDENT), json={"previous": {"grade": 12}, "labels": None}).status_code == 204
    with factory() as db:
        assert db.get(ExamPaper, 100).bank_labels is None
        assert db.get(ExamPaper, 101).bank_labels is None and db.get(ExamPaper, 3).bank_labels is None
