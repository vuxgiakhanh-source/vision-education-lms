"""Keep bank classification separate from practice access and question tags."""
import sqlalchemy as sa
from alembic import op

revision = "e92c6a1d5340"
down_revision = "b80dc6fb473a"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("exam_papers", sa.Column("bank_labels", sa.JSON(), nullable=True))


def downgrade():
    op.drop_column("exam_papers", "bank_labels")
