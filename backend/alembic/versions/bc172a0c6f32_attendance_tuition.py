"""Distinguish receipt anchors from historical manual charges."""
from alembic import op
import sqlalchemy as sa

revision = "bc172a0c6f32"
down_revision = "ab3910c2d465"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "attendance_charges",
        sa.Column("charge_id", sa.Integer(), sa.ForeignKey("tuition_charges.id", ondelete="CASCADE"), primary_key=True),
    )


def downgrade():
    op.drop_table("attendance_charges")
