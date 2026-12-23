"""Record explicit class closure and individual enrollment outcomes."""
from alembic import op
import sqlalchemy as sa

revision = "b8c5a4f1290e"
down_revision = "f7042c91be30"


def upgrade():
    op.add_column("classes", sa.Column("end_reason", sa.String(12), nullable=True))
    op.add_column("classes", sa.Column("end_signature", sa.String(64), nullable=True))
    op.add_column("class_enrollments", sa.Column("exit_kind", sa.String(12), nullable=True))


def downgrade():
    op.drop_column("class_enrollments", "exit_kind")
    op.drop_column("classes", "end_signature")
    op.drop_column("classes", "end_reason")
