"""Kho tài liệu theo khối và năm học đã chuyển khối của học sinh."""
import sqlalchemy as sa
from alembic import op

revision = "e7b2c40d9f15"
down_revision = "c981ac1df203"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("students", sa.Column("promoted_school_year", sa.Integer(), nullable=True))
    op.create_table(
        "grade_materials",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("upload_id", sa.String(36), nullable=False),
        sa.Column("grade", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(255), nullable=False),
        sa.Column("description", sa.String(250), nullable=False),
        sa.Column("kind", sa.String(10), nullable=False),
        sa.Column("teaching_week", sa.Integer(), nullable=True),
        sa.Column("topic", sa.String(100), nullable=True),
        sa.Column("is_reference", sa.Boolean(), nullable=False),
        sa.Column("size_bytes", sa.BigInteger(), nullable=False),
        sa.Column("storage_path", sa.String(100), nullable=False),
        sa.Column("created_by", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.UniqueConstraint("upload_id", name="uq_grade_materials_upload_id"),
        sa.CheckConstraint("grade IN (10, 11, 12)", name="ck_grade_materials_grade"),
        sa.CheckConstraint("kind IN ('lesson', 'exercise', 'review', 'summary', 'other')", name="ck_grade_materials_kind"),
        sa.CheckConstraint("teaching_week >= 1", name="ck_grade_materials_teaching_week"),
    )
    op.create_index("ix_grade_materials_grade", "grade_materials", ["grade"])


def downgrade():
    op.drop_table("grade_materials")
    op.drop_column("students", "promoted_school_year")
