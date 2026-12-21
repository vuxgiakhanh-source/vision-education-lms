"""Store multiple-choice options in the teacher question bank."""
import sqlalchemy as sa
from alembic import op

revision = "fab103cb927d"
down_revision = "f5024d9c7ba6"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("teacher_questions", sa.Column("options", sa.JSON(), nullable=True))


def downgrade():
    op.drop_column("teacher_questions", "options")
