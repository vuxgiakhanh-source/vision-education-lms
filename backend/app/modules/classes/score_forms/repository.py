from sqlalchemy import and_, case, delete, func, inspect, or_, select, update
from sqlalchemy.orm import aliased

from app.core.enums.user_role import TEACHING_STAFF, UserRole
from app.models.classroom import Class
from app.models.schedule import ClassSession as Lesson
from app.models.schedule import SessionAbsence
from app.models.schedule import SessionAttendance as Present
from app.models.schedule import SessionsTransfer as Transfer
from app.models.score_form import ScoreForm, ScoreItem, ScoreMark
from app.models.user import User


def forms_ready(db):
    # A pre-migration database can still serve existing exams. Check once per request,
    # using the same connection, so a later request sees an applied migration.
    if "score_forms_ready" not in db.info:
        db.info["score_forms_ready"] = inspect(db.connection()).has_table("score_marks")
    return db.info["score_forms_ready"]


def posted_scores(viewer_id: int, *, archive: bool = False):
    # Negative IDs keep classroom assignments distinct from online exams in existing grade matrices.
    # Only confirmed attendance counts. Corrections to attendance therefore also correct the average.
    # Em đổi ca tạm làm bài ở lớp khác: điểm thuộc buổi gốc, nên vẫn nằm trong bảng điểm và báo cáo của lớp em.
    origin = select(func.min(Transfer.original_session_id)).where(
        Transfer.student_id == Present.student_id, Transfer.replacement_sessions_id == Lesson.id,
        Transfer.superseded_at.is_(None), Transfer.requires_confirmation.is_(False),
    ).correlate(Present, Lesson).scalar_subquery()
    home = aliased(Lesson)
    home_class = aliased(Class)
    viewer = aliased(User)
    # Quyền tổng hợp theo lớp gốc. Nhận thay một buổi chỉ cấp quyền thao tác phiếu.
    can_read = or_(
        viewer.role.in_([UserRole.TEACHER, UserRole.ADMIN]) if archive else viewer.role == UserRole.TEACHER,
        and_(viewer.role == UserRole.TEACHING_ASSISTANT, home_class.assistant_id == viewer.id),
    )
    title = case((home.class_id != Lesson.class_id, ScoreItem.title.concat(" · ").concat(Class.name)),
                 else_=ScoreItem.title)
    return select(
        (-ScoreItem.id).label("id"), title.label("title"), home.class_id, home.id.label("session_id"),
        Lesson.starts_at.label("opens_at"), Lesson.ends_at.label("closes_at"), Present.student_id,
        func.coalesce(ScoreMark.score, 0).label("score"), ScoreForm.closed_at.label("submitted_at"),
    ).select_from(ScoreForm).join(Lesson, Lesson.id == ScoreForm.session_id).join(
        ScoreItem, ScoreItem.session_id == Lesson.id
    ).join(Class, Class.id == Lesson.class_id).join(Present, Present.session_id == Lesson.id).join(
        home, home.id == func.coalesce(origin, Lesson.id)
    ).join(home_class, home_class.id == home.class_id).join(
        viewer, viewer.id == viewer_id
    ).outerjoin(ScoreMark, and_(
        ScoreMark.item_id == ScoreItem.id, ScoreMark.student_id == Present.student_id
    )).where(ScoreForm.closed_at.is_not(None), Lesson.status == "scheduled", viewer.is_active.is_(True), can_read)


class ScoreFormRepository:
    def __init__(self, db):
        self.db = db

    def transaction(self):
        return self.db.begin()

    def lock_creator(self, uid, role):
        # Shift handovers lock staff before changing duty. Take the creator FK's
        # shared lock first, before get_session locks the lesson and shift.
        return self.db.scalar(select(User.id).where(
            User.id == uid, User.role == role, User.is_active.is_(True),
            User.must_change_password.is_(False),
        ).with_for_update(read=True))

    def class_assistant(self, sid):
        return self.db.scalar(select(Class.assistant_id).join(Lesson, Lesson.class_id == Class.id).where(Lesson.id == sid))

    def ready(self):
        return forms_ready(self.db)

    def teacher_active(self, uid, version):
        return self.db.scalar(select(User.id).where(
            User.id == uid, User.role.in_(TEACHING_STAFF), User.access_version == version,
            User.is_active.is_(True), User.must_change_password.is_(False),
        )) is not None

    def first_item_id(self, sid):
        return self.db.scalar(select(func.min(ScoreItem.id)).where(ScoreItem.session_id == sid))

    def attendance_state(self, sid):
        present = select(Present.student_id).where(Present.session_id == sid)
        absent = select(SessionAbsence.student_id, SessionAbsence.pending).where(SessionAbsence.session_id == sid)
        return frozenset(self.db.scalars(present)), frozenset(self.db.execute(absent))

    def form_viewers(self, students):
        rows = self.db.execute(select(Present.session_id, Present.student_id, User.access_version)
            .join(User, User.id == Present.student_id)
            .join(ScoreForm, ScoreForm.session_id == Present.session_id)
            .where(Present.student_id.in_(students), User.is_active.is_(True),
                   User.role == UserRole.STUDENT, User.must_change_password.is_(False)))
        result = {}
        for sid, uid, version in rows:
            result.setdefault(sid, []).append((uid, version))
        return result

    def student_forms(self, session_ids):
        if not session_ids:
            return []
        return self.db.execute(select(Lesson.id, Lesson.starts_at, Class.name, ScoreForm.closed_at,
            select(func.max(ScoreItem.id)).where(ScoreItem.session_id == Lesson.id).scalar_subquery().label("last_item"))
            .select_from(ScoreForm).join(Lesson, Lesson.id == ScoreForm.session_id)
            .join(Class, Class.id == Lesson.class_id)
            .where(Lesson.id.in_(session_ids), Lesson.status == "scheduled")
            .order_by(ScoreForm.closed_at.is_not(None), Lesson.starts_at.desc(), Lesson.id.desc())).all()

    def form(self, sid):
        return self.db.get(ScoreForm, sid)

    def items(self, sid):
        return self.db.scalars(select(ScoreItem).where(ScoreItem.session_id == sid).order_by(ScoreItem.id)).all()

    def marks(self, sid, uid=None):
        query = select(ScoreMark).join(ScoreItem).where(ScoreItem.session_id == sid)
        if isinstance(uid, set):
            query = query.where(ScoreMark.student_id.in_(uid))
        elif uid is not None:
            query = query.where(ScoreMark.student_id == uid)
        return {(row.student_id, row.item_id): row for row in self.db.scalars(query)}

    def viewers(self, sid, students):
        return self.db.execute(
            select(Present.student_id, User.access_version)
            .join(User, User.id == Present.student_id)
            .where(Present.session_id == sid, Present.student_id.in_(students),
                   User.role == UserRole.STUDENT, User.is_active.is_(True),
                   User.must_change_password.is_(False))
        ).all()

    def present(self, sid, uid):
        return self.db.get(Present, (sid, uid)) is not None

    def lock_submissions(self, sid, ids):
        # Form edits and closing take an exclusive lesson lock. Serialize
        # duplicate submissions on the student's attendance row before any
        # snapshot read, including when the first mark does not yet exist.
        lesson = self.db.scalar(select(Lesson.id).where(
            Lesson.id == sid, Lesson.status == "scheduled",
        ).with_for_update(read=True))
        if lesson is None:
            return set()
        return set(self.db.scalars(select(Present.student_id).where(
            Present.session_id == sid, Present.student_id.in_(ids)
        ).order_by(Present.student_id).with_for_update()))

    def advance_version(self, sid, count):
        self.db.execute(update(ScoreForm).where(ScoreForm.session_id == sid)
                        .values(version=ScoreForm.version + count).execution_options(synchronize_session=False))

    def add_items(self, sid, teacher, titles, form):
        if form is None:
            self.db.add(ScoreForm(session_id=sid, teacher_id=teacher))
            self.db.flush()
        else:
            form.version += 1
        self.db.add_all(ScoreItem(session_id=sid, title=title) for title in titles)

    def item_marked(self, item_id):
        return self.db.scalar(select(ScoreMark.item_id).where(ScoreMark.item_id == item_id).limit(1)) is not None

    def remove_item(self, item):
        self.db.delete(item)

    def remove(self, sid):
        ids = select(ScoreItem.id).where(ScoreItem.session_id == sid)
        self.db.execute(delete(ScoreMark).where(ScoreMark.item_id.in_(ids)).execution_options(synchronize_session=False))
        self.db.execute(delete(ScoreItem).where(ScoreItem.session_id == sid))
        self.db.execute(delete(ScoreForm).where(ScoreForm.session_id == sid))

    def save(self, uid, item, value, mark):
        if mark is None:
            self.db.add(ScoreMark(student_id=uid, item_id=item.id, score=value))
        else:
            mark.score = value
