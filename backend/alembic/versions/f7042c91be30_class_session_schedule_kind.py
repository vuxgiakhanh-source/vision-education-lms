"""Distinguish recurring lessons, one-off lessons and moved exceptions."""
from alembic import op
import sqlalchemy as sa

revision = "f7042c91be30"
down_revision = "ed21f305c9aa"


def upgrade():
    op.add_column("class_sessions", sa.Column("schedule_kind", sa.String(12), nullable=True))


def downgrade():
    op.drop_column("class_sessions", "schedule_kind")
