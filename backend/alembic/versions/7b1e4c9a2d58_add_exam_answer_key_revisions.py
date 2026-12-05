"""Keep replaced answer keys when a teacher edits answers after publishing."""

from alembic import op
import sqlalchemy as sa


revision = "7b1e4c9a2d58"
down_revision = "3e8ac91f52b4"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "exam_answer_key_revisions",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("paper_id", sa.Integer(), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("key", sa.JSON(), nullable=False),
        sa.Column("replaced_by", sa.Integer(), nullable=False),
        sa.Column("replaced_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["paper_id"], ["exam_papers.id"]),
        sa.ForeignKeyConstraint(["replaced_by"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("paper_id", "version", name="uq_exam_answer_key_revisions_paper_version"),
    )


def downgrade() -> None:
    op.drop_table("exam_answer_key_revisions")
