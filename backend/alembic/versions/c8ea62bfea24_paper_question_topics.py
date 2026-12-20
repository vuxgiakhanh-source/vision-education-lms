"""Store teacher-assigned question topics independently from locked paper content."""
from alembic import op
import sqlalchemy as sa

revision = "c8ea62bfea24"
down_revision = "ba7105ef643c"


def upgrade():
    op.add_column("exam_papers", sa.Column("question_topics", sa.JSON(), nullable=True))


def downgrade():
    op.drop_column("exam_papers", "question_topics")
