"""Phones that receive push notices, and the queue flag on each notice."""
import sqlalchemy as sa
from alembic import op

revision = "d5b07f3c81ae"
down_revision = "c3e8f1a2b9d4"
branch_labels = None
depends_on = None


def upgrade():
    # Existing notices stay false, so nobody is pushed their old history.
    op.add_column("notifications", sa.Column("push_pending", sa.Boolean(), server_default=sa.false(), nullable=False))
    op.create_index("ix_notifications_push_pending", "notifications", ["push_pending", "id"])
    op.create_table(
        "push_subscriptions",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("access_version", sa.Integer(), nullable=False),
        sa.Column("endpoint_hash", sa.String(64), nullable=False),
        sa.Column("endpoint", sa.String(1024), nullable=False),
        sa.Column("p256dh", sa.String(100), nullable=False),
        sa.Column("auth", sa.String(32), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.UniqueConstraint("endpoint_hash", name="uq_push_subscriptions_endpoint_hash"),
    )
    op.create_index("ix_push_subscriptions_user_id", "push_subscriptions", ["user_id"])


def downgrade():
    op.drop_table("push_subscriptions")
    op.drop_index("ix_notifications_push_pending", table_name="notifications")
    op.drop_column("notifications", "push_pending")
