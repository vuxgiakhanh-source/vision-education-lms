"""Classify exams, homework and practice."""
from alembic import op
import sqlalchemy as sa

revision = "348bf72b915c"
down_revision = "aa423072bd31"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("exams", sa.Column("kind", sa.String(12), nullable=False, server_default="exam"))
    op.create_check_constraint("ck_exams_kind", "exams", "kind IN ('exam', 'homework', 'practice')")


def downgrade():
    op.drop_constraint("ck_exams_kind", "exams", type_="check")
    op.drop_column("exams", "kind")
