"""Lưu thời điểm cô chuyển khối thay cho năm học: năm học mới bắt đầu từ lúc cô bấm chuyển."""
import sqlalchemy as sa
from alembic import op

revision = "f3a91c6e7d20"
down_revision = "e7b2c40d9f15"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("students", sa.Column("promoted_at", sa.DateTime(), nullable=True))
    op.drop_column("students", "promoted_school_year")


def downgrade():
    op.add_column("students", sa.Column("promoted_school_year", sa.Integer(), nullable=True))
    op.drop_column("students", "promoted_at")
