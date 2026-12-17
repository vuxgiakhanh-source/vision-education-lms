"""Lưu yêu cầu xếp buổi bù và kết quả nhập Excel để gửi lại."""
import sqlalchemy as sa
from alembic import op

revision = "6b2f3c91e4a7"
down_revision = "f3a91c6e7d20"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("class_sessions", sa.Column("makeup_for_session_id", sa.Integer(), nullable=True))
    op.add_column("class_sessions", sa.Column("makeup_requested_at", sa.DateTime(), nullable=True))
    op.create_unique_constraint("uq_class_sessions_makeup_source", "class_sessions", ["makeup_for_session_id"])
    op.create_foreign_key("fk_class_sessions_makeup_source", "class_sessions", "class_sessions",
                          ["makeup_for_session_id"], ["id"], ondelete="SET NULL")
    op.create_table(
        "student_import_receipts",
        sa.Column("teacher_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("input_digest", sa.String(64), primary_key=True),
        sa.Column("fingerprint", sa.String(64), nullable=False),
        sa.Column("class_ids", sa.JSON(), nullable=False),
    )


def downgrade():
    op.drop_table("student_import_receipts")
    op.drop_constraint("fk_class_sessions_makeup_source", "class_sessions", type_="foreignkey")
    op.drop_constraint("uq_class_sessions_makeup_source", "class_sessions", type_="unique")
    op.drop_column("class_sessions", "makeup_requested_at")
    op.drop_column("class_sessions", "makeup_for_session_id")
