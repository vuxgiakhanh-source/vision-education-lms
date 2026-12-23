"""Receipt corrections and tuition credits."""
from alembic import op
from sqlalchemy import BigInteger, CheckConstraint, Column, Date, DateTime, ForeignKey, Integer, String

revision = "ed21f305c9aa"
down_revision = "bc172a0c6f32"


def upgrade():
    op.add_column("tuition_receipts", Column("replaces_id", String(36)))
    op.create_index("uq_receipt_replaces", "tuition_receipts", ["replaces_id"], unique=True)
    op.create_table("tuition_adjustments",
        Column("id", String(36), primary_key=True),
        Column("teacher_id", Integer, ForeignKey("users.id"), nullable=False),
        Column("student_id", Integer, ForeignKey("students.user_id"), nullable=False),
        Column("period", Date, nullable=False),
        Column("kind", String(8), nullable=False),
        Column("amount", BigInteger, nullable=False),
        Column("occurred_on", Date, nullable=False),
        Column("method", String(12)),
        Column("reason", String(250)),
        Column("created_at", DateTime, nullable=False),
        CheckConstraint("amount > 0", name="ck_adjustment_positive"),
        CheckConstraint("kind IN ('carry','refund')", name="ck_adjustment_kind"),
    )
    op.create_index("ix_adjustment_period", "tuition_adjustments", ["teacher_id", "period", "student_id"])
    op.create_index("ix_adjustment_history", "tuition_adjustments", ["teacher_id", "occurred_on"])


def downgrade():
    op.drop_table("tuition_adjustments")
    op.drop_index("uq_receipt_replaces", table_name="tuition_receipts")
    op.drop_column("tuition_receipts", "replaces_id")
