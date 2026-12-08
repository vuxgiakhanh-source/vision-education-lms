"""Keep manually unmarked students on a closed attendance roster."""

from alembic import op
import sqlalchemy as sa


revision = "ce29d10b7a54"
down_revision = "a6e02b1d94c8"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("session_absences", sa.Column("pending", sa.Boolean(), nullable=False, server_default="0"))


def downgrade() -> None:
    op.drop_column("session_absences", "pending")
