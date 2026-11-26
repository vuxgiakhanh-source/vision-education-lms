"""Separate saving a paper from showing it in the exam bank.

Revision ID: 5c2e8a1f9d47
Revises: ac428c42c621
"""

import sqlalchemy as sa
from alembic import op

revision = "5c2e8a1f9d47"
down_revision = "ac428c42c621"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "exam_papers",
        sa.Column("visibility", sa.String(10), nullable=False, server_default="private"),
    )
    op.add_column("exam_papers", sa.Column("client_key", sa.String(36), nullable=True))
    # Đề có sẵn trước migration này đều đang hiện trong Kho (danh sách Kho trước đây không lọc), giữ nguyên.
    op.execute("UPDATE exam_papers SET visibility = 'bank'")
    op.create_check_constraint("ck_exam_papers_visibility", "exam_papers", "visibility IN ('private', 'bank')")
    op.create_unique_constraint("uq_exam_papers_owner_client_key", "exam_papers", ["created_by", "client_key"])


def downgrade() -> None:
    # UNIQUE (created_by, client_key) bắt đầu bằng cột có khóa ngoại nên MySQL có thể đã bỏ chỉ mục tự tạo
    # `created_by` của khóa ngoại và dùng UNIQUE thay. Tạo lại đúng tên cũ trước khi bỏ UNIQUE (tránh lỗi 1553).
    bind = op.get_bind()
    has_fk_index = bind.exec_driver_sql(
        "SELECT 1 FROM information_schema.statistics WHERE table_schema = DATABASE() "
        "AND table_name = 'exam_papers' AND index_name = 'created_by' LIMIT 1"
    ).first()
    if has_fk_index is None:
        op.create_index("created_by", "exam_papers", ["created_by"])
    op.drop_constraint("uq_exam_papers_owner_client_key", "exam_papers", type_="unique")
    op.drop_constraint("ck_exam_papers_visibility", "exam_papers", type_="check")
    op.drop_column("exam_papers", "client_key")
    op.drop_column("exam_papers", "visibility")
