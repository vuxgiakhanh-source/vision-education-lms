"""Link uploaded source files to exam drafts."""

from alembic import op
import sqlalchemy as sa


revision = "9f2a6c4d8b10"
down_revision = "7d3b9c4e2a10"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("exams") as batch:
        batch.add_column(sa.Column("source_file_id", sa.Integer(), nullable=True))
        batch.create_index("ix_exams_source_file_id", ["source_file_id"])
        batch.create_foreign_key("fk_exams_source_file_id", "exam_source_files", ["source_file_id"], ["id"])

    # Các đề riêng đã chốt trước đây lưu được nguồn qua paper_id.
    op.execute(sa.text("""
        UPDATE exams
        SET source_file_id = (
            SELECT source.id FROM exam_papers AS paper
            JOIN exam_source_files AS source ON source.id = paper.source_file_id
            WHERE paper.id = exams.paper_id AND paper.created_by = exams.created_by
              AND source.owner_id = exams.created_by AND paper.visibility = 'private'
              AND source.kind IN ('pdf', 'docx')
        )
        WHERE status = 'draft' AND discarded_at IS NULL AND paper_id IS NOT NULL
    """))


def downgrade() -> None:
    with op.batch_alter_table("exams") as batch:
        batch.drop_constraint("fk_exams_source_file_id", type_="foreignkey")
        batch.drop_index("ix_exams_source_file_id")
        batch.drop_column("source_file_id")
