"""Nhãn cá nhân, lượt luyện câu lẻ và thao tác bỏ câu khỏi ngân hàng."""
from alembic import op
import sqlalchemy as sa

revision = "ab62d45fe390"
down_revision = "e12c9fc533d5"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "practice_question_events",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("student_id", sa.Integer, sa.ForeignKey("users.id"), nullable=False),
        sa.Column("paper_id", sa.Integer, sa.ForeignKey("exam_papers.id"), nullable=False),
        sa.Column("question_id", sa.String(40), nullable=False),
        sa.Column("client_key", sa.String(36), nullable=False),
        sa.Column("created_at", sa.DateTime, nullable=False),
        sa.Column("action", sa.String(12), nullable=False),
        sa.Column("data", sa.JSON, nullable=False),
        sa.UniqueConstraint("student_id", "client_key", name="uq_practice_question_event_request"),
        sa.Index("ix_practice_question_event_student", "student_id", "id"),
    )


def downgrade():
    op.drop_table("practice_question_events")
