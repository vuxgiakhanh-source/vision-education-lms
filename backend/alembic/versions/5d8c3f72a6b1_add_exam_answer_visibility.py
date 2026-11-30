"""Store whether students may see correct answers after the exam."""

from alembic import op
import sqlalchemy as sa


revision = "5d8c3f72a6b1"
down_revision = "4b9a2d7c15e0"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("exams", sa.Column("show_correct_answers", sa.Boolean(), nullable=False, server_default="0"))


def downgrade() -> None:
    op.drop_column("exams", "show_correct_answers")
