"""Store whether a Word exam shuffles questions and options for each student."""

from alembic import op
import sqlalchemy as sa


revision = "d3f8a1c5b207"
down_revision = "9c4d2e7f1a36"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # NULL: cô chưa chọn (kỳ thi mới sẽ được hỏi). Kỳ thi có sẵn đều đang đảo nên ghi rõ là đảo.
    op.add_column("exams", sa.Column("shuffle_questions", sa.Boolean(), nullable=True))
    op.execute("UPDATE exams SET shuffle_questions = 1")


def downgrade() -> None:
    op.drop_column("exams", "shuffle_questions")
