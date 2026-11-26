"""store the class and student choices of exam drafts"""

import sqlalchemy as sa
from alembic import op

revision = "ac428c42c621"
down_revision = "b6ca807d19a2"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("exams", sa.Column("audience", sa.JSON(), nullable=True))


def downgrade() -> None:
    op.drop_column("exams", "audience")
