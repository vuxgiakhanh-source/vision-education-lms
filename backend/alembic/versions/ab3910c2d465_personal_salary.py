from alembic import op
import sqlalchemy as sa

revision = "ab3910c2d465"
down_revision = "f21c8e6a304d"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "assistant_rates",
        sa.Column("assistant_id", sa.Integer(), sa.ForeignKey("users.id"), primary_key=True),
        sa.Column("starts_on", sa.Date(), primary_key=True),
        sa.Column("ends_on", sa.Date()),
        sa.Column("amount", sa.Integer()),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.CheckConstraint("amount > 0", name="ck_personal_positive"),
        sa.CheckConstraint("ends_on >= starts_on", name="ck_personal_dates"),
    )
    op.create_table(
        "salary_payments",
        sa.Column("assistant_id", sa.Integer(), sa.ForeignKey("users.id"), primary_key=True),
        sa.Column("month", sa.String(7), primary_key=True),
        sa.Column("paid", sa.BigInteger(), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.CheckConstraint("paid >= 0", name="ck_paid_nonnegative"),
    )


def downgrade():
    op.drop_table("salary_payments")
    op.drop_table("assistant_rates")
