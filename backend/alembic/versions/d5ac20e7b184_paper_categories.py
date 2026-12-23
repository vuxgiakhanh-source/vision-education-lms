"""Seed the shared paper categories, including existing custom labels."""
import sqlalchemy as sa
from alembic import op

revision = "d5ac20e7b184"
down_revision = "b61ef2c3a458"
branch_labels = None
depends_on = None


def upgrade():
    db = op.get_bind()
    names = ["Luyện chuyên đề","Kiểm tra thường xuyên","Giữa kỳ I","Cuối kỳ I","Giữa kỳ II","Cuối kỳ II","Thi thử tốt nghiệp THPT","Tổng ôn","Khác"]
    papers = sa.table("exam_papers", sa.column("id"), sa.column("bank_labels", sa.JSON()))
    for labels in db.scalars(sa.select(papers.c.bank_labels).where(
            papers.c.bank_labels.is_not(None)).order_by(papers.c.id)):
        if labels and labels.get("category") and labels["category"] not in names:
            names.append(labels["category"])
    table = op.create_table(
        "paper_categories",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("names", sa.JSON(), nullable=False),
        sa.CheckConstraint("id = 1", name="ck_paper_categories_singleton"),
    )
    db.execute(table.insert().values(id=1, version=1, names=names))


def downgrade():
    op.drop_table("paper_categories")
