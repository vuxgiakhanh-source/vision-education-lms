"""Grade prices and individual tuition adjustments."""
from alembic import op
from sqlalchemy import CheckConstraint, Column, Date, ForeignKey, Integer, String, UniqueConstraint

revision = "e724fd39a106"
down_revision = "d5ac20e7b184"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "tuition_rates",
        Column("id", Integer, primary_key=True),
        Column("teacher_id", Integer, ForeignKey("users.id"), nullable=False),
        Column("scope", String(12), nullable=False),
        Column("target", Integer, nullable=False),
        Column("kind", String(12), nullable=False),
        Column("value", Integer, nullable=False),
        Column("starts_on", Date, nullable=False),
        Column("ends_on", Date),
        Column("version", Integer, nullable=False),
        UniqueConstraint("teacher_id", "scope", "target", "starts_on", name="uq_tuition_rate_start"),
        CheckConstraint("scope IN ('grade','student','session')", name="ck_rate_scope"),
        CheckConstraint("kind IN ('fixed','percent','discount')", name="ck_rate_kind"),
        CheckConstraint("value >= 0 AND value <= 100000000", name="ck_rate_value"),
        CheckConstraint("ends_on IS NULL OR ends_on >= starts_on", name="ck_rate_dates"),
    )


def downgrade():
    op.drop_table("tuition_rates")
