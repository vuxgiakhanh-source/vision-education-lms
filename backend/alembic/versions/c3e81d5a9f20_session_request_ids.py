"""Remember which Add-sessions request created a lesson so a resent request never adds it twice."""
import sqlalchemy as sa
from alembic import op

revision = "c3e81d5a9f20"
down_revision = "af04e6cc8127"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("class_sessions", sa.Column("request_id", sa.String(36), nullable=True))
    op.create_index("ix_class_sessions_request_id", "class_sessions", ["request_id"])


def downgrade():
    op.drop_index("ix_class_sessions_request_id", table_name="class_sessions")
    op.drop_column("class_sessions", "request_id")
