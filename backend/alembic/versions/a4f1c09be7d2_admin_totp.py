"""Store the admin's authenticator secret and one-time recovery codes."""
import sqlalchemy as sa
from alembic import op

revision = "a4f1c09be7d2"
down_revision = "90abc712bd45"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "admin_totp",
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"),
                  primary_key=True, autoincrement=False),
        sa.Column("secret", sa.String(255), nullable=False),
        sa.Column("confirmed_at", sa.DateTime(), nullable=True),
        sa.Column("last_step", sa.Integer(), nullable=False),
        sa.Column("recovery", sa.JSON(), nullable=False),
    )


def downgrade():
    op.drop_table("admin_totp")
