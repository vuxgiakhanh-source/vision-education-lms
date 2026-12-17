from sqlalchemy import and_, delete, func, inspect, select

from app.models.classroom import Class
from app.models.schedule import ClassSession as Lesson, SessionAttendance as Present
from app.models.score_form import ScoreForm, ScoreItem, ScoreMark


def forms_ready(db):
    # A pre-migration database can still serve existing exams. Check once per request,
    # using the same connection, so a later request sees an applied migration.
    if "score_forms_ready" not in db.info:
        db.info["score_forms_ready"] = inspect(db.connection()).has_table("score_marks")
    return db.info["score_forms_ready"]


def posted_scores(teacher_id):
    # Negative IDs keep classroom assignments distinct from online exams in existing grade matrices.
    # Only confirmed attendance counts. Corrections to attendance therefore also correct the average.
    return select(
        (-ScoreItem.id).label("id"), ScoreItem.title, Lesson.class_id, Lesson.id.label("session_id"),
        Lesson.starts_at.label("opens_at"), Lesson.ends_at.label("closes_at"), Present.student_id,
        func.coalesce(ScoreMark.score, 0).label("score"), ScoreForm.closed_at.label("submitted_at"),
    ).select_from(ScoreForm).join(Lesson, Lesson.id == ScoreForm.session_id).join(
        ScoreItem, ScoreItem.session_id == Lesson.id
    ).join(Present, Present.session_id == Lesson.id).outerjoin(ScoreMark, and_(
        ScoreMark.item_id == ScoreItem.id, ScoreMark.student_id == Present.student_id
    )).where(ScoreForm.closed_at.is_not(None), ScoreForm.teacher_id == teacher_id, Lesson.status == "scheduled")


class ScoreFormRepository:
    def __init__(self, db):
        self.db = db

    def transaction(self):
        return self.db.begin()

    def ready(self):
        return forms_ready(self.db)

    def student_forms(self, uid):
        return self.db.execute(select(Lesson.id, Lesson.starts_at, Class.name, ScoreForm.closed_at)
            .select_from(ScoreForm).join(Lesson, Lesson.id == ScoreForm.session_id)
            .join(Class, Class.id == Lesson.class_id).join(Present, Present.session_id == Lesson.id)
            .where(Present.student_id == uid, Lesson.status == "scheduled")
            .order_by(ScoreForm.closed_at.is_not(None), Lesson.starts_at.desc())).all()

    def form(self, sid):
        return self.db.get(ScoreForm, sid)

    def items(self, sid):
        return self.db.scalars(select(ScoreItem).where(ScoreItem.session_id == sid).order_by(ScoreItem.id)).all()

    def marks(self, sid, uid=None):
        query = select(ScoreMark).join(ScoreItem).where(ScoreItem.session_id == sid)
        if uid is not None:
            query = query.where(ScoreMark.student_id == uid)
        return {(row.student_id, row.item_id): row for row in self.db.scalars(query)}

    def present(self, sid, uid):
        return self.db.get(Present, (sid, uid)) is not None

    def add_items(self, sid, teacher, titles, form):
        if form is None:
            self.db.add(ScoreForm(session_id=sid, teacher_id=teacher))
            self.db.flush()
        else:
            form.version += 1
        self.db.add_all(ScoreItem(session_id=sid, title=title) for title in titles)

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
