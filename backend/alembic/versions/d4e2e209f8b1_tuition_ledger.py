"""Create tuition charges and receipts."""
from alembic import op
import sqlalchemy as sa

revision = "d4e2e209f8b1"
down_revision = "c8ea62bfea24"


def upgrade():
    op.create_table(
        "tuition_charges",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("teacher_id", sa.Integer, sa.ForeignKey("users.id"), nullable=False),
        sa.Column("student_id", sa.Integer, sa.ForeignKey("students.user_id"), nullable=False),
        sa.Column("period", sa.Date, nullable=False),
        sa.Column("amount", sa.BigInteger, nullable=False),
        sa.UniqueConstraint("teacher_id", "student_id", "period", name="uq_tuition_charge_scope"),
        sa.CheckConstraint("amount > 0", name="ck_tuition_charge_positive"),
    )
    op.create_table(
        "tuition_receipts",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("charge_id", sa.Integer, sa.ForeignKey("tuition_charges.id"), nullable=False),
        sa.Column("amount", sa.BigInteger, nullable=False),
        sa.Column("received_on", sa.Date, nullable=False),
        sa.Column("method", sa.String(12), nullable=False),
        sa.Column("cancelled_at", sa.DateTime, nullable=True),
        sa.Column("cancellation_reason", sa.String(250), nullable=True),
        sa.CheckConstraint("amount > 0", name="ck_tuition_receipt_positive"),
    )
    op.create_index("ix_tuition_receipts_charge_id", "tuition_receipts", ["charge_id"])


def downgrade():
    op.drop_table("tuition_receipts")
    op.drop_table("tuition_charges")
