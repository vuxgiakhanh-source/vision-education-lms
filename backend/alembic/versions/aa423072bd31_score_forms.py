"""Phiếu nhập điểm theo buổi."""
from alembic import op
import sqlalchemy as sa

revision = "aa423072bd31"
down_revision = "6b2f3c91e4a7"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table("score_forms",
        sa.Column("session_id", sa.Integer, sa.ForeignKey("class_sessions.id", ondelete="CASCADE"), primary_key=True, autoincrement=False),
        sa.Column("teacher_id", sa.Integer, sa.ForeignKey("users.id"), nullable=False),
        sa.Column("closed_at", sa.DateTime),
        sa.Column("version", sa.Integer, nullable=False))
    op.create_table("score_items",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("session_id", sa.Integer, sa.ForeignKey("score_forms.session_id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("title", sa.String(120), nullable=False))
    op.create_table("score_marks",
        sa.Column("item_id", sa.Integer, sa.ForeignKey("score_items.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("student_id", sa.Integer, sa.ForeignKey("students.user_id"), primary_key=True),
        sa.Column("score", sa.Numeric(4, 2), nullable=False),
        sa.CheckConstraint("score >= 0 AND score <= 10", name="ck_score_marks_range"))


def downgrade():
    for name in ("score_marks", "score_items", "score_forms"):
        op.drop_table(name)
