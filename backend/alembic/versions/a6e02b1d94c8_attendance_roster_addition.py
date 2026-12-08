"""Allow a teacher to record attendance for a student added after closing."""

from alembic import op
import sqlalchemy as sa


revision = "a6e02b1d94c8"
down_revision = "0f6d3c82a971"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("sessions_transfers", sa.Column("attendance_addition", sa.String(6), nullable=True))


def downgrade() -> None:
    op.drop_column("sessions_transfers", "attendance_addition")
