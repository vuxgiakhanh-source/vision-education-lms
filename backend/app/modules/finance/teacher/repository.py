from sqlalchemy import and_, func, select
from sqlalchemy.orm import aliased
from sqlalchemy.orm import Session

from app.core.enums.user_role import UserRole
from app.models.classroom import Class
from app.models.schedule import ClassSession, SessionAttendance, SessionsTransfer
from app.models.student import Student
from app.models.tuition import AttendanceCharge, TuitionCharge, TuitionRate, TuitionReceipt
from app.models.tuition_adjustment import TuitionAdjustment
from app.models.user import User


class TuitionRepository:
    def __init__(self, db: Session):
        self.db = db

    def student_exists(self, student_id):
        return self.db.scalar(select(Student.user_id).where(Student.user_id == student_id)) is not None

    def charge(self, teacher, charge_id):
        return self.db.scalar(select(TuitionCharge).where(
            TuitionCharge.teacher_id == teacher, TuitionCharge.id == charge_id
        ).with_for_update())

    def receipt(self, id):
        return self.db.scalar(select(TuitionReceipt).where(TuitionReceipt.id == id))

    def paid(self, charge_id):
        return self.db.scalar(select(func.coalesce(func.sum(TuitionReceipt.amount), 0)).where(
            TuitionReceipt.charge_id == charge_id, TuitionReceipt.cancelled_at.is_(None)
        ))

    def anchor(self, teacher, period, student_id):
        return self.db.scalar(select(TuitionCharge).where(
            TuitionCharge.teacher_id == teacher, TuitionCharge.period == period,
            TuitionCharge.student_id == student_id).with_for_update())

    def automatic(self, charge_id):
        return self.db.get(AttendanceCharge, charge_id) is not None

    def attended(self, start, end, student_id=None):
        lesson, presence = ClassSession, SessionAttendance
        transfer, original, group = SessionsTransfer, aliased(ClassSession), aliased(Class)
        # Only a confirmed replacement changes the source class. The original presence gives way
        # only when the replacement itself is billed; otherwise an attended lesson would be lost.
        outgoing, target, taken = aliased(SessionsTransfer), aliased(ClassSession), aliased(SessionAttendance)
        moved = select(outgoing.student_id).join(target, target.id == outgoing.replacement_sessions_id).join(
            taken, and_(taken.session_id == target.id, taken.student_id == outgoing.student_id)).where(
            target.status == "scheduled", target.attendance_closed_at.is_not(None),
            outgoing.student_id == presence.student_id, outgoing.original_session_id == lesson.id,
            outgoing.replacement_sessions_id.is_not(None), outgoing.replacement_sessions_id != lesson.id,
            outgoing.superseded_at.is_(None), outgoing.requires_confirmation.is_(False)).exists()
        query = (select(presence.student_id, User.full_name, lesson.id, lesson.starts_at, lesson.ends_at,
                        lesson.topic, Class.name, Class.grade, original.id.label("source_id"),
                        original.starts_at.label("source_time"), group.name.label("source_class"),
                        group.grade.label("source_grade"))
                 .select_from(lesson).join(Class, Class.id == lesson.class_id)
                 .join(presence, presence.session_id == lesson.id)
                 .join(User, User.id == presence.student_id)
                 .outerjoin(transfer, and_(transfer.student_id == presence.student_id,
                                           transfer.replacement_sessions_id == lesson.id,
                                           transfer.original_session_id != lesson.id,
                                           transfer.superseded_at.is_(None),
                                           transfer.requires_confirmation.is_(False)))
                 .outerjoin(original, original.id == func.coalesce(transfer.original_session_id,
                                                                   lesson.makeup_for_session_id))
                 .outerjoin(group, group.id == original.class_id)
                 .where(lesson.status == "scheduled", lesson.attendance_closed_at.is_not(None),
                        lesson.starts_at >= start, lesson.starts_at < end, ~moved)
                 .order_by(lesson.starts_at, lesson.id, original.id))
        if student_id is not None:
            query = query.where(presence.student_id == student_id)
        return self.db.execute(query).all()

    def charges(self, teacher, period):
        paid = select(func.coalesce(func.sum(TuitionReceipt.amount), 0)).where(
            TuitionReceipt.charge_id == TuitionCharge.id, TuitionReceipt.cancelled_at.is_(None)
        ).correlate(TuitionCharge).scalar_subquery()
        return self.db.execute(select(
            TuitionCharge.id, TuitionCharge.student_id, User.full_name.label("student"), TuitionCharge.amount,
            paid.label("paid"), AttendanceCharge.charge_id.is_not(None).label("automatic"),
        ).join(User, User.id == TuitionCharge.student_id).outerjoin(
            AttendanceCharge, AttendanceCharge.charge_id == TuitionCharge.id).where(
            TuitionCharge.teacher_id == teacher, TuitionCharge.period == period
        ).order_by(User.full_name, TuitionCharge.id)).mappings().all()

    def receipts(self, teacher, start, end):
        receipt = TuitionReceipt
        replacement = aliased(TuitionReceipt)
        return self.db.execute(select(
            receipt.id, receipt.charge_id, TuitionCharge.student_id, User.full_name.label("student"), receipt.amount, TuitionCharge.period,
            receipt.received_on, receipt.method, receipt.cancelled_at, receipt.cancellation_reason,
            receipt.replaces_id, replacement.id.label("replacement_id"),
        ).select_from(receipt).join(TuitionCharge, TuitionCharge.id == receipt.charge_id)
         .outerjoin(replacement, replacement.replaces_id == receipt.id)
         .join(User, User.id == TuitionCharge.student_id)
         .where(TuitionCharge.teacher_id == teacher, receipt.received_on >= start, receipt.received_on < end)
         .order_by(receipt.received_on.desc(), receipt.id)).mappings().all()

    def adjustments(self, teacher, period, previous, student_id=None):
        a = TuitionAdjustment
        query = select(a, User.full_name).join(User, User.id == a.student_id).where(
            a.teacher_id == teacher, (a.period == period) | ((a.period == previous) & (a.kind == "carry")))
        if student_id is not None:
            query = query.where(a.student_id == student_id)
        return self.db.execute(query).all()

    def history(self, teacher, start, end):
        a = TuitionAdjustment
        return self.db.execute(select(a, User.full_name).join(User, User.id == a.student_id).where(
            a.teacher_id == teacher, a.occurred_on >= start, a.occurred_on < end)).all()

    def lock_prices(self, teacher):
        return self.db.scalar(select(User.id).where(User.id == teacher, User.is_active.is_(True),
                                                     User.role == UserRole.TEACHER).with_for_update())

    def rates(self, teacher):
        return self.db.scalars(select(TuitionRate).where(TuitionRate.teacher_id == teacher)
                               .order_by(TuitionRate.starts_on.desc(), TuitionRate.id.desc())).all()

    def rate_students(self, target=None):
        query = select(Student.user_id.label("id"), User.full_name.label("name"), Student.grade,
                       Student.withdrawn_at).join(User, User.id == Student.user_id)
        if target is not None:
            query = query.where(Student.user_id == target).with_for_update()
        return self.db.execute(query.order_by(User.full_name)).all()

    def rate_sessions(self, target=None):
        query = select(ClassSession.id, Class.name, Class.grade, ClassSession.teaching_week,
                       ClassSession.starts_at, ClassSession.status).join(Class, Class.id == ClassSession.class_id)
        if target is not None:
            query = query.where(ClassSession.id == target).with_for_update()
        return self.db.execute(query.order_by(ClassSession.starts_at.desc())).all()
