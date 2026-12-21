"""Anchor each homework deadline to the assigned lesson, even after transfers."""
import sqlalchemy as sa
from alembic import op

revision = "e1bcb2817a04"
down_revision = "d94b1752eae4"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("exam_participants", sa.Column("homework_session_id", sa.Integer(), nullable=True))
    op.add_column("exam_participants", sa.Column("homework_due_at", sa.DateTime(), nullable=True))
    op.create_index("ix_homework_lesson", "exam_participants", ["homework_session_id", "student_id"])


def downgrade():
    op.drop_index("ix_homework_lesson", table_name="exam_participants")
    op.drop_column("exam_participants", "homework_due_at")
    op.drop_column("exam_participants", "homework_session_id")
