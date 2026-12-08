"""Store closed attendance and a snapshot of absences."""

from alembic import op
import sqlalchemy as sa


revision = "0f6d3c82a971"
down_revision = "ae726be1fa09"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("class_sessions", sa.Column("attendance_closed_at", sa.DateTime(), nullable=True))
    op.create_table(
        "session_absences",
        sa.Column("session_id", sa.Integer(), nullable=False),
        sa.Column("student_id", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(["session_id"], ["class_sessions.id"]),
        sa.ForeignKeyConstraint(["student_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("session_id", "student_id"),
    )
    op.create_index("ix_session_absences_student_id", "session_absences", ["student_id"])


def downgrade() -> None:
    op.drop_table("session_absences")
    op.drop_column("class_sessions", "attendance_closed_at")
