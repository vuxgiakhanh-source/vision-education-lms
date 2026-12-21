"""Explicit grade access and difficulty labels for teacher practice papers."""
import sqlalchemy as sa
from alembic import op

revision = "c7a425df2b19"
down_revision = "b631fc28ed40"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("exam_papers", sa.Column("practice_grade", sa.Integer(), nullable=True))
    op.add_column("exam_papers", sa.Column("question_difficulties", sa.JSON(), nullable=True))


def downgrade():
    op.drop_column("exam_papers", "question_difficulties")
    op.drop_column("exam_papers", "practice_grade")
