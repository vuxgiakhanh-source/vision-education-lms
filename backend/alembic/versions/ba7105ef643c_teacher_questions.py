"""Private teacher questions."""
from alembic import op
import sqlalchemy as sa

revision = "ba7105ef643c"
down_revision = "ab62d45fe390"


def upgrade():
    op.create_table(
        "teacher_questions",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("teacher_id", sa.Integer, sa.ForeignKey("users.id"), nullable=False),
        sa.Column("grade", sa.String(2), nullable=False),
        sa.Column("topic", sa.String(200), nullable=False),
        sa.Column("level", sa.String(30), nullable=False),
        sa.Column("content", sa.Text, nullable=False),
        sa.Column("answer", sa.Text, nullable=False),
        sa.Column("version", sa.Integer, nullable=False),
    )
    op.create_index("ix_teacher_questions_teacher_id", "teacher_questions", ["teacher_id"])


def downgrade():
    op.drop_table("teacher_questions")
