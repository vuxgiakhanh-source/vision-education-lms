"""Remember the last weekly-schedule save per class so a resent save returns its result instead of 409."""
import sqlalchemy as sa
from alembic import op

revision = "4b7e2a91c0d3"
down_revision = "c3e81d5a9f20"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("classes", sa.Column("weekly_request_id", sa.String(36), nullable=True))
    op.add_column("classes", sa.Column("weekly_result", sa.Text(), nullable=True))


def downgrade():
    op.drop_column("classes", "weekly_result")
    op.drop_column("classes", "weekly_request_id")
