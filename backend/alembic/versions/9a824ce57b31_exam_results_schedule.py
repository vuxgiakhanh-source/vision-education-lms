"""Store pending exam result publication separately.

Revision ID: 9a824ce57b31
Revises: d4e2e209f8b1
"""

from datetime import datetime, timedelta, timezone

import sqlalchemy as sa
from alembic import op

revision = "9a824ce57b31"
down_revision = "d4e2e209f8b1"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("exams", sa.Column("results_scheduled_at", sa.DateTime(), nullable=True))
    exams = sa.table(
        "exams", sa.column("status", sa.String()), sa.column("results_visible_at", sa.DateTime()),
        sa.column("results_scheduled_at", sa.DateTime()),
    )
    now = datetime.now(timezone(timedelta(hours=7))).replace(tzinfo=None)
    op.execute(
        exams.update()
        .where(exams.c.status == "published", exams.c.results_visible_at > op.inline_literal(now, type_=sa.DateTime()))
        .ordered_values((exams.c.results_scheduled_at, exams.c.results_visible_at), (exams.c.results_visible_at, None))
    )
    op.create_index("ix_exams_status_results_scheduled_at", "exams", ["status", "results_scheduled_at"])


def downgrade() -> None:
    op.drop_index("ix_exams_status_results_scheduled_at", table_name="exams")
    op.drop_column("exams", "results_scheduled_at")
