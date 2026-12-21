"""Store shared knowledge and exercise type IDs on each paper."""
import sqlalchemy as sa
from alembic import op

revision = "f5024d9c7ba6"
down_revision = "e92c6a1d5340"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("exam_papers", sa.Column("question_classification", sa.JSON(), nullable=True))


def downgrade():
    op.drop_column("exam_papers", "question_classification")
