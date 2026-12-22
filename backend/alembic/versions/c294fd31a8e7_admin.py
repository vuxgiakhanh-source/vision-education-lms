"""Administration, per-day presence and operational samples."""
from alembic import op
import sqlalchemy as sa

revision = "c294fd31a8e7"
down_revision = "eb50042a62da"


def upgrade():
    settings = op.create_table("admin_settings",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=False),
        sa.Column("version", sa.Integer, nullable=False),
        sa.Column("data", sa.JSON, nullable=False))
    op.bulk_insert(settings, [dict(id=1, version=1, data={})])
    op.create_table("admin_audit",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("at", sa.DateTime, nullable=False, index=True),
        sa.Column("actor", sa.Integer), sa.Column("role", sa.String(32)),
        sa.Column("area", sa.String(36), nullable=False), sa.Column("action", sa.String(100), nullable=False),
        sa.Column("target", sa.String(255), nullable=False), sa.Column("status", sa.Integer, nullable=False),
        sa.Column("ip", sa.String(64)), sa.Column("changes", sa.JSON, nullable=False))
    op.create_index("ix_admin_audit_actor", "admin_audit", ["actor", "id"])
    op.create_table("admin_activity",
        sa.Column("day", sa.Date, primary_key=True), sa.Column("uid", sa.Integer, primary_key=True, autoincrement=False),
        sa.Column("seen", sa.DateTime, nullable=False, index=True), sa.Column("area", sa.String(24), nullable=False),
        sa.Column("views", sa.Integer, nullable=False), sa.Column("materials", sa.Integer, nullable=False))
    op.create_table("admin_samples",
        sa.Column("at", sa.DateTime, primary_key=True), sa.Column("source", sa.String(60), primary_key=True),
        sa.Column("online", sa.Integer, nullable=False), sa.Column("data", sa.JSON, nullable=False))


def downgrade():
    for table in ("admin_samples", "admin_activity", "admin_audit", "admin_settings"):
        op.drop_table(table)
