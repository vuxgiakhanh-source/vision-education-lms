"""Assistant assignments, shift exchanges and monthly attendance."""
import sqlalchemy as sa
from alembic import op

revision = "7ad14c902e38"
down_revision = "e72a3426d8ab"
branch_labels = None
depends_on = None


def upgrade():
    # Existing classes remain unassigned until a teacher selects their assistant.
    with op.batch_alter_table("classes") as batch:
        batch.add_column(sa.Column("assigned_at", sa.DateTime()))
        batch.add_column(sa.Column("assistant_id", sa.Integer()))
        batch.create_index("ix_classes_assistant_id", ["assistant_id"])
        batch.create_foreign_key("fk_classes_assistant", "users", ["assistant_id"], ["id"])
    op.create_table(
        "assistant_shifts",
        sa.Column("session_id", sa.Integer(), sa.ForeignKey("class_sessions.id"), primary_key=True),
        sa.Column("assistant_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False, index=True),
        sa.Column("kind", sa.String(12), nullable=False),
    )
    op.create_table(
        "assistant_shift_requests",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("sender_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("recipient_id", sa.Integer(), sa.ForeignKey("users.id")),
        sa.Column("session_id", sa.Integer(), sa.ForeignKey("class_sessions.id"), nullable=False),
        sa.Column("exchange_id", sa.Integer(), sa.ForeignKey("class_sessions.id")),
        sa.Column("starts_at", sa.DateTime(), nullable=False),
        sa.Column("exchange_at", sa.DateTime()),
        sa.Column("status", sa.String(12), nullable=False, index=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("resolved_at", sa.DateTime()),
    )


def downgrade():
    op.drop_table("assistant_shift_requests")
    op.drop_table("assistant_shifts")
    with op.batch_alter_table("classes") as batch:
        batch.drop_constraint("fk_classes_assistant", type_="foreignkey")
        batch.drop_index("ix_classes_assistant_id")
        batch.drop_column("assistant_id")
        batch.drop_column("assigned_at")
