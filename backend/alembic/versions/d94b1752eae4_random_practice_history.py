"""Keep ordered references to each student's random practice answers."""
import sqlalchemy as sa
from alembic import op

revision = "d94b1752eae4"
down_revision = "c7a425df2b19"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "practice_random_sets",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("student_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("client_key", sa.String(36), nullable=False),
        sa.Column("title", sa.String(255), nullable=False),
        sa.Column("question_count", sa.Integer(), nullable=False),
        sa.Column("answer_keys", sa.JSON(), nullable=False),
        sa.Column("started_at", sa.DateTime(), nullable=False),
        sa.Column("submitted_at", sa.DateTime()),
        sa.Column("checked", sa.Integer(), nullable=False),
        sa.Column("correct", sa.Integer(), nullable=False),
        sa.UniqueConstraint("student_id", "client_key", name="uq_random_set_student_key"),
    )
    op.create_index("ix_random_set_history", "practice_random_sets", ["student_id", "submitted_at"])


def downgrade():
    op.drop_table("practice_random_sets")
