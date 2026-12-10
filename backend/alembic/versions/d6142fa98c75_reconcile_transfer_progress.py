"""Repair overstated attendance progress on active permanent transfers."""

import sqlalchemy as sa
from alembic import op


revision = "d6142fa98c75"
down_revision = "c92bd710e486"
branch_labels = None
depends_on = None


def upgrade() -> None:
    connection = op.get_bind()
    metadata = sa.MetaData()
    enrollments = sa.Table("class_enrollments", metadata, autoload_with=connection)
    sessions = sa.Table("class_sessions", metadata, autoload_with=connection)
    classes = sa.Table("classes", metadata, autoload_with=connection)
    attendance = sa.Table("session_attendances", metadata, autoload_with=connection)

    active = connection.execute(sa.select(
        enrollments.c.id, enrollments.c.student_id, enrollments.c.class_id, enrollments.c.starts_at,
        enrollments.c.completed_through_teaching_week, classes.c.grade,
    ).join(classes, classes.c.id == enrollments.c.class_id).where(
        enrollments.c.ends_at.is_(None), enrollments.c.completed_through_teaching_week > 0,
    )).all()

    for enrollment in active:
        completed = connection.scalar(sa.select(sa.func.max(sessions.c.teaching_week)).select_from(
            attendance.join(sessions, attendance.c.session_id == sessions.c.id).join(classes, sessions.c.class_id == classes.c.id)
        ).where(
            attendance.c.student_id == enrollment.student_id, classes.c.grade == enrollment.grade,
            sessions.c.status == "scheduled", sessions.c.starts_at <= enrollment.starts_at,
        )) or 0
        if completed >= enrollment.completed_through_teaching_week:
            continue

        first_session_id = connection.scalar(sa.select(sessions.c.id).where(
            sessions.c.class_id == enrollment.class_id, sessions.c.status == "scheduled",
            sessions.c.teaching_week > completed, sessions.c.ends_at > enrollment.starts_at,
            sa.or_(sessions.c.attendance_closed_at.is_(None), sessions.c.attendance_closed_at > enrollment.starts_at),
        ).order_by(sessions.c.starts_at, sessions.c.id).limit(1))
        connection.execute(enrollments.update().where(enrollments.c.id == enrollment.id).values(
            completed_through_teaching_week=completed, entry_session_id=first_session_id,
        ))


def downgrade() -> None:
    # Corrections reflect the remaining attendance records and are not reverted.
    pass
