"""Store teacher notes for individual students in a class session."""

import sqlalchemy as sa
from alembic import op


revision = "c92bd710e486"
down_revision = "8c9b2d6e71af"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "session_attendance_notes",
        sa.Column("session_id", sa.Integer(), sa.ForeignKey("class_sessions.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("student_id", sa.Integer(), sa.ForeignKey("students.user_id", ondelete="CASCADE"), primary_key=True),
        sa.Column("note", sa.Text(), nullable=False),
    )
    op.create_index("ix_session_attendance_notes_student_id", "session_attendance_notes", ["student_id"])


def downgrade() -> None:
    op.drop_table("session_attendance_notes")
