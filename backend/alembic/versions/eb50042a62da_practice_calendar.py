"""Shared practice reporting calendar."""
import sqlalchemy as sa
from alembic import op

revision = "eb50042a62da"
down_revision = "a325cd8112ef"


def upgrade():
    op.create_table("practice_calendar",
                    sa.Column("id", sa.Integer(), primary_key=True, autoincrement=False),
                    sa.Column("version", sa.Integer(), nullable=False),
                    sa.Column("boundaries", sa.JSON(), nullable=False))


def downgrade():
    op.drop_table("practice_calendar")
