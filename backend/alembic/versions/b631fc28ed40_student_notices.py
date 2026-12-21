"""Store targeted student messages alongside existing bell history."""
import sqlalchemy as sa
from alembic import op

revision = "b631fc28ed40"
down_revision = "6ed213df80ab"
branch_labels = None
depends_on = None


def upgrade():
    for name, length in (("title", 100), ("body", 512), ("href", 200), ("event_key", 128)):
        op.add_column("notifications", sa.Column(name, sa.String(length), nullable=True))
    op.create_unique_constraint("uq_notice_event", "notifications", ["event_key", "user_id"])


def downgrade():
    op.drop_constraint("uq_notice_event", "notifications", type_="unique")
    for name in ("event_key", "href", "body", "title"):
        op.drop_column("notifications", name)
