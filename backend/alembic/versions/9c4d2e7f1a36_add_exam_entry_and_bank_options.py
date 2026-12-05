"""Store the early-entry and save-to-bank options of an exam."""

from alembic import op
import sqlalchemy as sa


revision = "9c4d2e7f1a36"
down_revision = "7b1e4c9a2d58"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("exams", sa.Column("early_entry", sa.Boolean(), nullable=False, server_default="1"))
    op.add_column("exams", sa.Column("save_to_bank", sa.Boolean(), nullable=False, server_default="1"))


def downgrade() -> None:
    op.drop_column("exams", "save_to_bank")
    op.drop_column("exams", "early_entry")
