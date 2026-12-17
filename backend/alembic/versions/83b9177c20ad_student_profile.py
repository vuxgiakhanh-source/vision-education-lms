"""Persist teacher notes and guard concurrent student profile edits."""

import sqlalchemy as sa
from alembic import op

revision = "83b9177c20ad"
down_revision = "91aa7cc2ed37"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("students", sa.Column("teacher_note", sa.Text(), nullable=True))
    op.add_column("students", sa.Column("profile_version", sa.Integer(), nullable=False, server_default="0"))


def downgrade():
    op.drop_column("students", "profile_version")
    op.drop_column("students", "teacher_note")
