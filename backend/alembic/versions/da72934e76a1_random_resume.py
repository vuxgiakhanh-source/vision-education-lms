"""Persist the draw before the first answer for cross-device resume."""
import sqlalchemy as sa
from alembic import op

revision = "da72934e76a1"
down_revision = "c7312b48ec50"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("practice_random_sets", sa.Column("draw", sa.JSON(), nullable=True))


def downgrade():
    op.drop_column("practice_random_sets", "draw")
