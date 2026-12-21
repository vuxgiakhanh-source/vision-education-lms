"""Private ordered question collections for repeated practice."""
from alembic import op
import sqlalchemy as sa

revision = "a325cd8112ef"
down_revision = "fab103cb927d"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "practice_collections",
        sa.Column("student_id", sa.Integer(), sa.ForeignKey("users.id"), primary_key=True),
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("title", sa.String(120), nullable=False),
        sa.Column("grade", sa.Integer(), nullable=False),
        sa.Column("questions", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("removed", sa.Boolean(), nullable=False),
    )
    op.add_column("practice_random_sets", sa.Column("collection_id", sa.String(36)))


def downgrade():
    op.drop_column("practice_random_sets", "collection_id")
    op.drop_table("practice_collections")
