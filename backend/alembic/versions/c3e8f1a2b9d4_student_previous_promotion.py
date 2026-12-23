"""Keep the promotion before the latest one so a mistaken promotion can be undone (slice 5.4)."""
import sqlalchemy as sa
from alembic import op

revision = "c3e8f1a2b9d4"
down_revision = "9d41c7e2b6a8"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("students", sa.Column("previous_promoted_at", sa.DateTime(), nullable=True))


def downgrade():
    op.drop_column("students", "previous_promoted_at")
