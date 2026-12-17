"""Distinguish withdrawn students from those waiting for placement."""
import sqlalchemy as sa
from alembic import op

revision = "c981ac1df203"
down_revision = "83b9177c20ad"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("students", sa.Column("withdrawn_at", sa.DateTime(), nullable=True))
    op.add_column("students", sa.Column("enrollment_version", sa.Integer(), nullable=False, server_default="0"))


def downgrade():
    op.drop_column("students", "enrollment_version")
    op.drop_column("students", "withdrawn_at")
