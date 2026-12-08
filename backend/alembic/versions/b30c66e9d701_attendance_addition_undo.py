"""Remember the assignment before a teacher adds a student to attendance."""

from alembic import op
import sqlalchemy as sa


revision = "b30c66e9d701"
down_revision = "ce29d10b7a54"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("sessions_transfers", sa.Column("attendance_addition_undo", sa.JSON(), nullable=True))


def downgrade() -> None:
    op.drop_column("sessions_transfers", "attendance_addition_undo")
