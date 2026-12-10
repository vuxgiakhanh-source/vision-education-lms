"""Store a teacher's shared attendance note on the class session."""

import sqlalchemy as sa
from alembic import op


revision = "8c9b2d6e71af"
down_revision = "b30c66e9d701"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("class_sessions", sa.Column("attendance_note", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("class_sessions", "attendance_note")
