from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.modules.auth.login.router import login_router
from app.modules.auth.session.router import session_router
from app.modules.auth.change_password.router import change_password_router
from app.modules.auth.me.router import me_router
from app.modules.classes.attendance.router import teacher_attendance_router
from app.modules.dashboard.student.attendance.router import student_attendance_router
from app.modules.exams.teacher.imports.router import exam_import_router
from app.modules.exams.student.room.router import student_room_router
from app.modules.exams.teacher.drafts.router import exam_drafts_router
from app.modules.exams.teacher.exam_bank.router import exam_bank_router
from app.modules.exams.teacher.monitor.router import exam_monitor_router
from app.modules.exams.teacher.papers.router import exam_papers_router
from app.modules.health.router import health_router
from app.modules.schedule.student.permanent_transfers.router import permanent_transfer_router
from app.modules.schedule.student.upcoming.router import student_upcoming_router
from app.modules.schedule.student.temporary_transfers.router import temporary_transfer_router
from app.modules.schedule.student.weekly.router import weekly_schedule_router
from app.modules.schedule.teacher.router import teacher_schedule_router
from app.modules.sessions.router import teaching_session_router
from app.modules.students.teacher.imports.router import router as student_import_router
from app.core.config import settings
from app.core.error_middleware import UnhandledErrorMiddleware

# Production không công khai tài liệu API (/docs, /redoc, /openapi.json).
docs_urls = {"docs_url": None, "redoc_url": None, "openapi_url": None} if settings.is_production else {}
app = FastAPI(**docs_urls)

app.include_router(health_router)
app.include_router(student_import_router)
app.include_router(login_router)
app.include_router(session_router)
app.include_router(change_password_router)
app.include_router(me_router)
app.include_router(student_upcoming_router)
app.include_router(weekly_schedule_router)
app.include_router(temporary_transfer_router)
app.include_router(permanent_transfer_router)
app.include_router(teacher_schedule_router)
app.include_router(teaching_session_router)
app.include_router(teacher_attendance_router)
app.include_router(student_attendance_router)
# Giám sát phải đứng trước nháp: GET /teacher/exams/published không được để GET /teacher/exams/{exam_id} bắt trước.
app.include_router(exam_monitor_router)
app.include_router(exam_drafts_router)
app.include_router(exam_bank_router)
app.include_router(exam_import_router)
app.include_router(exam_papers_router)
app.include_router(student_room_router)


# Thứ tự: middleware thêm SAU nằm ở NGOÀI. CORS phải ngoài cùng để phản hồi 500 vẫn có header CORS.
app.add_middleware(UnhandledErrorMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    # Trình duyệt khác origin chỉ đọc được Retry-After (503 khi đăng nhập dồn, 429 khi sai mật khẩu) nếu được mở ra.
    expose_headers=["Retry-After"],
)
