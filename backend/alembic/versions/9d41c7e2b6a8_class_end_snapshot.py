"""Record what ending a class changed so a mistaken end can be restored (slice 4.3)."""
import sqlalchemy as sa
from alembic import op

revision = "9d41c7e2b6a8"
down_revision = "4b7e2a91c0d3"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("classes", sa.Column("end_snapshot", sa.Text(), nullable=True))


def downgrade():
    op.drop_column("classes", "end_snapshot")
