"""School and optional parent contact for student profiles."""
from alembic import op
import sqlalchemy as sa

revision = "4be719a8b0c1"
down_revision = "d6142fa98c75"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("students", sa.Column("school_name", sa.String(255), nullable=True))
    op.add_column("students", sa.Column("parent_phone", sa.String(10), nullable=True))


def downgrade():
    op.drop_column("students", "parent_phone")
    op.drop_column("students", "school_name")
