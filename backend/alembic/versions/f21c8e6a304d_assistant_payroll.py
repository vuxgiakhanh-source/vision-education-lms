from alembic import op
import sqlalchemy as sa

revision = "f21c8e6a304d"
down_revision = "e724fd39a106"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "assistant_locks",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("assistant_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("since", sa.DateTime(), nullable=False),
        sa.Column("until", sa.DateTime()),
    )
    op.create_index("ix_assistant_locks_period", "assistant_locks", ["assistant_id", "since"])
    # A legacy disabled account has no reliable lock timestamp. Require review.
    op.execute("INSERT INTO assistant_locks (assistant_id, since) "
               "SELECT id, '2000-01-01 00:00:00' FROM users WHERE role='TEACHING_ASSISTANT' AND is_active=0")
    op.create_table(
        "salary_rates",
        sa.Column("starts_on", sa.Date(), primary_key=True),
        sa.Column("amount", sa.Integer(), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.CheckConstraint("amount > 0", name="ck_salary_positive"),
    )
    op.create_table(
        "work_decisions",
        sa.Column("session_id", sa.Integer(), sa.ForeignKey("class_sessions.id"), primary_key=True),
        sa.Column("assistant_id", sa.Integer(), sa.ForeignKey("users.id")),
        sa.Column("reason", sa.String(250), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("decided_by", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("decided_at", sa.DateTime(), nullable=False),
    )


def downgrade():
    op.drop_table("work_decisions")
    op.drop_table("salary_rates")
    op.drop_table("assistant_locks")
