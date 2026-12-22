"""Continuous foreground intervals for admin monitoring."""
from alembic import op
import sqlalchemy as sa

revision = "e72a3426d8ab"
down_revision = "c294fd31a8e7"


def upgrade():
    op.create_table("admin_presence",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("uid", sa.Integer, nullable=False, index=True),
        sa.Column("started", sa.DateTime, nullable=False),
        sa.Column("seen", sa.DateTime, nullable=False, index=True),
        sa.Column("device", sa.String(24), nullable=False),
        sa.Column("browser", sa.String(24), nullable=False),
        sa.Column("ip", sa.String(64)))


def downgrade():
    op.drop_table("admin_presence")
