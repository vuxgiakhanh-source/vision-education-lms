"""Import mọi model để Base.metadata biết đủ bảng.

Alembic autogenerate/check và Base.metadata.create_all (test SQLite) chỉ thấy những bảng
đã được import. Thêm model mới (ví dụ exam) thì thêm tên module vào dòng dưới,
đừng import thủ công từng model trong alembic/env.py.
"""

from app.models import admin, exam_grading, notification, question  # noqa: F401
from app.models import payroll, tuition, tuition_adjustment  # noqa: F401
from app.models import assistant_shift, auth_session, classroom, exam, exam_attempt, exam_paper, exam_source, material, practice, schedule, score_form, student, user  # noqa: F401
