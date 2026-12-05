"""Allow whole-page viewing for approved Word exams."""

from alembic import op
import sqlalchemy as sa


revision = "ae726be1fa09"
down_revision = "d3f8a1c5b207"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("exams", sa.Column("page_view", sa.Boolean(), server_default="0", nullable=False))


def downgrade() -> None:
    op.drop_column("exams", "page_view")
