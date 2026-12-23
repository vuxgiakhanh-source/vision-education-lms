"""Seed the center's document hierarchy without modifying personal trees."""
import sqlalchemy as sa
from alembic import op

revision = "9fc42a86de71"
down_revision = "7ad14c902e38"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "document_folder_tree",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("nodes", sa.JSON(), nullable=False),
        sa.Column("assignments", sa.JSON(), nullable=False),
        sa.CheckConstraint("id = 1", name="ck_document_folder_tree_singleton"),
    )
    # Exceed all old versions so a staff tab opened before deployment cannot
    # overwrite the shared tree with a private draft bearing the same version.
    op.execute("""
        INSERT INTO document_folder_tree (id, version, nodes, assignments)
        SELECT 1, (SELECT MAX(version) + 1 FROM teacher_folder_trees WHERE scope = 'documents'),
               t.nodes, t.assignments
        FROM teacher_folder_trees t JOIN users u ON u.id = t.teacher_id
        WHERE t.scope = 'documents' AND u.role = 'TEACHER'
        ORDER BY u.is_active DESC, u.id LIMIT 1
    """)


def downgrade():
    op.drop_table("document_folder_tree")
