"""Allow incomplete exam drafts and keep autosave keys after deletion."""

import sqlalchemy as sa
from alembic import context, op


revision = "e1d14f94ba37"
down_revision = "0d01383ecab9"
branch_labels = None
depends_on = None

REQUIRED_COLUMNS = {
    "paper_id": sa.Integer(),
    "title": sa.String(255),
    "opens_at": sa.DateTime(),
    "closes_at": sa.DateTime(),
    "duration_minutes": sa.Integer(),
}
COMPLETE_EXAM = " AND ".join(f"{column} IS NOT NULL" for column in REQUIRED_COLUMNS)


def upgrade() -> None:
    op.add_column("exams", sa.Column("autosave_key", sa.String(36), nullable=True))
    op.add_column("exams", sa.Column("discarded_at", sa.DateTime(), nullable=True))
    op.create_unique_constraint("uq_exams_owner_autosave_key", "exams", ["created_by", "autosave_key"])
    op.create_check_constraint("ck_exams_complete_outside_draft", "exams", f"status = 'draft' OR ({COMPLETE_EXAM})")
    for column, kind in REQUIRED_COLUMNS.items():
        op.alter_column("exams", column, existing_type=kind, nullable=True)


def downgrade() -> None:
    if not context.is_offline_mode():
        incomplete = op.get_bind().scalar(sa.text(f"SELECT 1 FROM exams WHERE NOT ({COMPLETE_EXAM}) LIMIT 1"))
        if incomplete is not None:
            raise RuntimeError("Không thể hạ migration khi còn bản nháp chưa đầy đủ hoặc đã xóa.")
    # MySQL không cho đổi NOT NULL trên cột đang có khóa ngoại (lỗi 1832): gỡ khóa ngoại của paper_id, đổi cột rồi tạo lại.
    paper_fks = [
        fk["name"]
        for fk in sa.inspect(op.get_bind()).get_foreign_keys("exams")
        if fk["constrained_columns"] == ["paper_id"]
    ] if not context.is_offline_mode() else []
    for name in paper_fks:
        op.drop_constraint(name, "exams", type_="foreignkey")
    op.drop_constraint("ck_exams_complete_outside_draft", "exams", type_="check")
    for column, kind in REQUIRED_COLUMNS.items():
        op.alter_column("exams", column, existing_type=kind, nullable=False)
    for name in paper_fks:
        op.create_foreign_key(name, "exams", "exam_papers", ["paper_id"], ["id"])
    # UNIQUE (created_by, autosave_key) có thể đang thay chỉ mục của khóa ngoại created_by; tạo lại chỉ mục đó trước (lỗi 1553).
    has_fk_index = op.get_bind().exec_driver_sql(
        "SELECT 1 FROM information_schema.statistics WHERE table_schema = DATABASE() "
        "AND table_name = 'exams' AND index_name = 'created_by' LIMIT 1"
    ).first() if not context.is_offline_mode() else True
    if has_fk_index is None:
        op.create_index("created_by", "exams", ["created_by"])
    op.drop_constraint("uq_exams_owner_autosave_key", "exams", type_="unique")
    op.drop_column("exams", "discarded_at")
    op.drop_column("exams", "autosave_key")
