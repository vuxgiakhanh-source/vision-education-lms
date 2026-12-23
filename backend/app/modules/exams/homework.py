"""Homework belongs to one lesson, even when the student moves that lesson."""
from collections import defaultdict
from datetime import timedelta

from sqlalchemy import and_, or_, select
from sqlalchemy.orm import aliased

from app.models.classroom import Class, ClassEnrollment
from app.models.exam import Exam, ExamParticipant
from app.models.exam_attempt import ExamAttempt
from app.models.schedule import ClassSession, SessionsTransfer
from app.modules.notifications.student import exam_notice
from app.modules.schedule.student.repository import ScheduleRepository


def refresh_lesson_deadlines(db, changed_ids, now):
    """Reconcile a moved lesson and students whose transfer now needs confirmation."""
    if not changed_ids:
        return
    db.flush()
    replacement = aliased(ClassSession)
    rows = db.execute(
        select(ExamParticipant.student_id, ClassSession.id, ClassSession.starts_at,
               replacement.starts_at, ExamParticipant.homework_due_at)
        .select_from(ExamParticipant)
        .join(ClassSession, ClassSession.id == ExamParticipant.homework_session_id)
        .outerjoin(SessionsTransfer, and_(
            SessionsTransfer.student_id == ExamParticipant.student_id,
            SessionsTransfer.original_session_id == ClassSession.id,
        ))
        .outerjoin(replacement, and_(
            replacement.id == SessionsTransfer.replacement_sessions_id, replacement.status == "scheduled",
            SessionsTransfer.superseded_at.is_(None), SessionsTransfer.requires_confirmation.is_(False),
        ))
        .where(ClassSession.status == "scheduled", ExamParticipant.homework_due_at > now, or_(
            ClassSession.id.in_(changed_ids), SessionsTransfer.replacement_sessions_id.in_(changed_ids),
        ))
    )
    groups = {}
    for uid, original_id, original, target, previous in rows:
        start = target or original
        if start != previous and start > now:
            groups.setdefault((original_id, start), set()).add(uid)
    for (original_id, start), ids in groups.items():
        move_homework(db, ids, original_id, start, now)


def bind_makeup_homework(db, cancelled_id, makeup, now):
    """Follow the replacement lesson, preserving a confirmed transfer and any promised later deadline."""
    db.flush()
    students = db.scalars(select(ExamParticipant.student_id).where(
        ExamParticipant.homework_session_id == cancelled_id,
        ExamParticipant.homework_due_at > now)).all()
    if not students:
        return
    targets = {uid: (makeup.id, makeup.starts_at) for uid in students}
    for uid, start in db.execute(select(SessionsTransfer.student_id, ClassSession.starts_at)
            .join(ClassSession, ClassSession.id == SessionsTransfer.replacement_sessions_id)
            .where(SessionsTransfer.original_session_id == makeup.id,
                   SessionsTransfer.student_id.in_(students), SessionsTransfer.superseded_at.is_(None),
                   SessionsTransfer.requires_confirmation.is_(False), ClassSession.status == "scheduled")):
        targets[uid] = (makeup.id, start)
    _apply_deadlines(db, targets, now, source_id=cancelled_id, keep_later=True)


def move_homework(db, student_ids, original_id, new_start, now):
    """Caller holds the student and lesson locks. Do not reopen an expired assignment."""
    if not student_ids or new_start <= now:
        return
    targets = {uid: (original_id, new_start) for uid in student_ids}
    _apply_deadlines(db, targets, now, source_id=original_id)


def reassign_homework(db, student_ids, grade, now, *, detached_only=False):
    """Follow the new enrollment. Without a future lesson keep the promised deadline, detached."""
    if not student_ids:
        return
    db.flush()
    query = select(ExamParticipant.student_id).where(
        ExamParticipant.student_id.in_(student_ids), ExamParticipant.homework_due_at > now,
    )
    if grade is not None:
        query = query.join(Class, Class.id == ExamParticipant.class_id).where(Class.grade == grade)
    if detached_only:
        query = query.where(ExamParticipant.homework_session_id.is_(None))
    ids = set(db.scalars(query))
    if not ids:
        return
    lessons = ScheduleRepository(db).homework_deadlines(list(ids), grade, now) if grade else {}
    _apply_deadlines(db, {uid: lessons.get(uid) for uid in ids}, now, detached_only=detached_only, grade=grade, keep_later=detached_only)


def attach_new_lessons(db, classroom, now):
    """A class with no future sessions just received its schedule."""
    ids = db.scalars(select(ClassEnrollment.student_id).where(
        ClassEnrollment.class_id == classroom.id, ClassEnrollment.starts_at <= now,
        or_(ClassEnrollment.ends_at.is_(None), ClassEnrollment.ends_at > now),
    )).all()
    reassign_homework(db, ids, classroom.grade, now, detached_only=True)


def _apply_deadlines(db, targets, now, *, source_id=None, detached_only=False, grade=None, keep_later=False):
    # One transaction with the enrollment change. Lock rooms in the same order for every group.
    query = select(ExamParticipant.exam_id).where(
        ExamParticipant.student_id.in_(targets), ExamParticipant.homework_due_at > now,
    )
    if grade is not None:
        query = query.join(Class, Class.id == ExamParticipant.class_id).where(Class.grade == grade)
    if source_id is not None:
        query = query.where(ExamParticipant.homework_session_id == source_id)
    for eid in db.scalars(query.distinct().order_by(ExamParticipant.exam_id)).all():
        exam = db.scalar(select(Exam).where(
            Exam.id == eid, Exam.status == "published", Exam.kind == "homework",
        ).with_for_update().execution_options(populate_existing=True))
        if exam is None or exam.homework_mode == "fixed":
            continue
        participants = db.scalars(select(ExamParticipant).where(
            ExamParticipant.exam_id == eid,
        ).order_by(ExamParticipant.student_id).with_for_update().execution_options(populate_existing=True)).all()
        changed = {}
        for row in participants:
            if row.student_id not in targets or not row.homework_due_at or row.homework_due_at <= now:
                continue
            if source_id is not None and row.homework_session_id != source_id:
                continue
            if detached_only and row.homework_session_id is not None:
                continue
            target = targets[row.student_id] or (None, row.homework_due_at)
            if keep_later:
                target = (target[0], max(target[1], row.homework_due_at))
            if target != (row.homework_session_id, row.homework_due_at):
                changed[row.student_id] = (row, target)
        if not changed:
            continue
        attempts = db.scalars(select(ExamAttempt).where(
            ExamAttempt.exam_id == eid, ExamAttempt.student_id.in_(changed),
        ).order_by(ExamAttempt.student_id, ExamAttempt.attempt_no).with_for_update()
            .execution_options(populate_existing=True))
        latest = {attempt.student_id: attempt for attempt in attempts}
        notices = defaultdict(list)
        updated = False
        for uid, (row, (lesson_id, due)) in changed.items():
            attempt = latest.get(uid)
            if attempt is not None:
                if attempt.status != "in_progress" or attempt.deadline_at <= now:
                    continue
                limit = attempt.started_at + timedelta(minutes=exam.duration_minutes)
                if attempt.deadline_at == min(row.homework_due_at, limit):
                    attempt.deadline_at = min(due, limit)
            if row.homework_due_at != due or lesson_id is None:
                notices[(due, lesson_id is None)].append(uid)
            row.homework_session_id, row.homework_due_at = lesson_id, due
            updated = True
        if not updated:
            continue
        exam.closes_at = max(p.homework_due_at for p in participants if p.homework_due_at is not None)
        exam.version += 1
        for (due, detached), ids in notices.items():
            title = "Giữ nguyên hạn bài tập" if detached else "Thay đổi hạn bài tập"
            exam_notice(db, exam, title, ids=ids, now=now, key=f"homework-due:{exam.version}",
                        detail=f" · Nộp trước {due:%H:%M ngày %d/%m/%Y}.")
        db.flush()
