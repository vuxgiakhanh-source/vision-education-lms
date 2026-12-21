"""Index due practice attempts for the background sweep."""

from alembic import op

revision = "41b8de906d25"
down_revision = "9a824ce57b31"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_index("ix_practice_attempts_status_deadline", "practice_attempts", ["status", "deadline_at"])


def downgrade() -> None:
    op.drop_index("ix_practice_attempts_status_deadline", table_name="practice_attempts")
