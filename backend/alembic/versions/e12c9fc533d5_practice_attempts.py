"""Lượt tự luyện trên đề của cô."""
from alembic import op
import sqlalchemy as sa

revision = "e12c9fc533d5"
down_revision = "348bf72b915c"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table("practice_attempts",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("student_id", sa.Integer, sa.ForeignKey("users.id"), nullable=False),
        sa.Column("paper_id", sa.Integer, sa.ForeignKey("exam_papers.id"), nullable=False),
        sa.Column("paper_title", sa.String(255), nullable=False),
        sa.Column("question_count", sa.Integer, nullable=False),
        sa.Column("duration_minutes", sa.Integer, nullable=False),
        sa.Column("started_at", sa.DateTime, nullable=False),
        sa.Column("deadline_at", sa.DateTime, nullable=False),
        sa.Column("submitted_at", sa.DateTime, nullable=True),
        sa.Column("status", sa.String(14), nullable=False),
        sa.Column("open_key", sa.Integer, nullable=True),
        sa.Column("answers", sa.JSON, nullable=False),
        sa.Column("answers_version", sa.Integer, nullable=False),
        sa.Column("results", sa.JSON, nullable=True),
        sa.Column("correct_count", sa.Integer, nullable=True),
        sa.Column("answer_key_version", sa.Integer, nullable=True),
        sa.UniqueConstraint("student_id", "paper_id", "open_key", name="uq_practice_attempts_open"),
        sa.CheckConstraint(
            "status IN ('in_progress', 'submitted', 'auto_submitted', 'cancelled')", name="ck_practice_attempts_status"
        ),
        sa.CheckConstraint(
            "(status = 'in_progress' AND open_key = 1) OR (status <> 'in_progress' AND open_key IS NULL)",
            name="ck_practice_attempts_open_key",
        ),
        sa.CheckConstraint("duration_minutes > 0", name="ck_practice_attempts_duration"))
    op.create_index("ix_practice_attempts_paper_id", "practice_attempts", ["paper_id"])
    op.create_index("ix_practice_attempts_student_started", "practice_attempts", ["student_id", "started_at"])


def downgrade():
    op.drop_table("practice_attempts")
