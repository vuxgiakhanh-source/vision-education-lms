"""Store the date of birth for student profiles."""

from alembic import op
import sqlalchemy as sa


revision = "3e8ac91f52b4"
down_revision = "5d8c3f72a6b1"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("students", sa.Column("date_of_birth", sa.Date(), nullable=True))


def downgrade() -> None:
    op.drop_column("students", "date_of_birth")
