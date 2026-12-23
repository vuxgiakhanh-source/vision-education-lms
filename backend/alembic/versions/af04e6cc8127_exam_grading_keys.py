"""Freeze the current grading key without touching attempts, scores or legacy history."""
import sqlalchemy as sa
from alembic import op

revision = "af04e6cc8127"
down_revision = "b8c5a4f1290e"
branch_labels = None
depends_on = None

scope = "e.status IN ('published','cancelled') AND e.kind IN ('exam','homework') AND e.paper_id IS NOT NULL"


def upgrade():
    if op.get_bind().scalar(sa.text(f"""SELECT COUNT(*) FROM exams e
            LEFT JOIN exam_answer_keys k ON k.paper_id=e.paper_id WHERE {scope} AND k.paper_id IS NULL""")):
        raise RuntimeError("Missing answer key for a published or cancelled exam")
    op.create_table("exam_grading_keys",
        sa.Column("exam_id", sa.Integer, sa.ForeignKey("exams.id", ondelete="CASCADE"),
                  primary_key=True, autoincrement=False),
        sa.Column("key", sa.JSON, nullable=False),
        sa.Column("scoring", sa.JSON, nullable=False),
        sa.Column("version", sa.Integer, nullable=False))
    op.create_table("exam_grading_revisions",
        sa.Column("exam_id", sa.Integer, sa.ForeignKey("exams.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("version", sa.Integer, primary_key=True),
        sa.Column("key", sa.JSON, nullable=False),
        sa.Column("replaced_by", sa.Integer, sa.ForeignKey("users.id"), nullable=False),
        sa.Column("replaced_at", sa.DateTime, nullable=False))
    op.execute(f"""INSERT INTO exam_grading_keys (exam_id, `key`, scoring, version)
        SELECT e.id, k.`key`, k.scoring, k.version
        FROM exams e JOIN exam_answer_keys k ON k.paper_id=e.paper_id WHERE {scope}""")


def downgrade():
    if op.get_bind().scalar(sa.text("SELECT COUNT(*) FROM exam_grading_revisions")):
        raise RuntimeError("Cannot discard independent exam key revisions")
    op.drop_table("exam_grading_revisions")
    op.drop_table("exam_grading_keys")
