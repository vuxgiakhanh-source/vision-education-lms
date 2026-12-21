"""Store assignment metadata on the exam, independently of the original paper."""
import sqlalchemy as sa
from alembic import op

revision = "c7312b48ec50"
down_revision = "e1bcb2817a04"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("exams", sa.Column("homework_week", sa.Integer(), nullable=True))
    op.add_column("exams", sa.Column("homework_mode", sa.String(12), nullable=True))
    op.add_column("exams", sa.Column("practice_grade", sa.Integer(), nullable=True))
    op.add_column("exams", sa.Column("practice_tags", sa.JSON(), nullable=True))


def downgrade():
    for name in ("practice_tags", "practice_grade", "homework_mode", "homework_week"):
        op.drop_column("exams", name)
