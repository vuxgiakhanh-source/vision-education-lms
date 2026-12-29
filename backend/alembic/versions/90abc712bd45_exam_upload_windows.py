"""Keep a rolling exam upload allowance per account."""
import sqlalchemy as sa
from alembic import op

revision = "90abc712bd45"
down_revision = "d5b07f3c81ae"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "exam_upload_windows",
        sa.Column("owner_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"),
                  primary_key=True, autoincrement=False),
        sa.Column("attempts", sa.JSON(), nullable=False),
    )


def downgrade():
    op.drop_table("exam_upload_windows")
