"""Separate document and question folders per teacher."""
import sqlalchemy as sa
from alembic import op

revision = "b80dc6fb473a"
down_revision = "da72934e76a1"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "teacher_folder_trees",
        sa.Column("teacher_id", sa.Integer(), sa.ForeignKey("users.id"), primary_key=True),
        sa.Column("scope", sa.String(12), primary_key=True),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("nodes", sa.JSON(), nullable=False),
        sa.Column("assignments", sa.JSON(), nullable=False),
    )


def downgrade():
    op.drop_table("teacher_folder_trees")
