"""Keep old login sessions invalid after teacher account changes."""

import sqlalchemy as sa
from alembic import op

revision = "91aa7cc2ed37"
down_revision = "4be719a8b0c1"
branch_labels = None
depends_on = None


def upgrade():
    for table in ("users", "refresh_tokens"):
        op.add_column(table, sa.Column("access_version", sa.Integer(), server_default="0", nullable=False))


def downgrade():
    for table in ("refresh_tokens", "users"):
        op.drop_column(table, "access_version")
