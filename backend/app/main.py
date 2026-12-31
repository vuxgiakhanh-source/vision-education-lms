from fastapi import Depends, FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from app.modules.auth.login.router import login_router
from app.modules.auth.session.router import session_router
from app.modules.auth.change_password.router import change_password_router
from app.modules.auth.me.router import me_router
from app.modules.classes.student.router import router as student_class_router
from app.modules.classes.teacher.archive.router import router as teacher_archive_router
from app.modules.classes.teacher.attendance.router import teacher_attendance_router
from app.modules.classes.teacher.weekly.router import router as class_weekly_router
from app.modules.classes.teacher.overview.router import router as teacher_classes_router
from app.modules.classes.teacher.students.router import router as teacher_class_students_router
from app.modules.classes.teacher.reports.router import router as teacher_reports_router
from app.modules.classes.score_forms.router import router as score_forms_router
from app.modules.classes.teacher.grades.router import router as teacher_class_grades_router
from app.modules.classes.teacher.promotion.router import router as teacher_promotion_router
from app.modules.dashboard.teacher.router import teacher_dashboard_router
from app.modules.dashboard.student.attendance.router import student_attendance_router
from app.modules.dashboard.student.live_reads import router as student_live_reads_router
from app.modules.exams.teacher.imports.router import exam_import_router, practice_import_router
from app.modules.exams.student.room.router import student_room_router
from app.modules.exams.student.leaderboard.router import router as student_leaderboard_router
from app.modules.finance.teacher.payroll.router import router as payroll_router
from app.modules.finance.teacher.router import router as teacher_finance_router
from app.modules.exams.teacher.drafts.router import exam_drafts_router
from app.modules.exams.teacher.exam_bank.router import exam_bank_router
from app.modules.exams.teacher.monitor.router import exam_monitor_router
from app.modules.exams.teacher.papers.router import exam_keys_router, exam_papers_router
from app.modules.health.router import health_router
from app.modules.materials.student.router import router as student_materials_router
from app.modules.materials.teacher.questions.router import router as teacher_questions_router
from app.modules.materials.teacher.router import router as teacher_materials_router
from app.modules.practice.student.router import router as student_practice_router
from app.modules.schedule.student.permanent_transfers.router import permanent_transfer_router
from app.modules.schedule.student.upcoming.router import student_upcoming_router
from app.modules.schedule.student.temporary_transfers.router import temporary_transfer_router
from app.modules.schedule.student.weekly.router import weekly_schedule_router
from app.modules.schedule.teacher.router import teacher_schedule_router
from app.modules.sessions.teacher.router import teaching_session_router
from app.modules.students.teacher.directory.router import router as student_directory_router
from app.modules.students.teacher.imports.router import router as student_import_router
from app.modules.students.teacher.accounts.router import router as student_account_router
from app.modules.students.teacher.profile.router import router as student_profile_router
from app.modules.students.teacher.enrollment.router import router as student_enrollment_router
from app.modules.students.teacher.results.router import router as student_results_router
from app.core.config import settings
from app.core.admin_audit import AuditRequests
from app.core.request_limits import RequestLimits, validation_error
from app.core.request_log import RequestLog, client_router
from app.core.admin_metrics import ApiMetrics, metrics_lifespan
from app.modules.admin.router import activity_router, router as admin_router
from app.modules.admin.two_factor.router import router as two_factor_router
from app.core.error_middleware import UnhandledErrorMiddleware
from app.core.changes import ChangeNotifications, router as changes_router
from app.database.database import get_session_factory
from app.modules.notifications.push.router import router as push_router
from app.modules.notifications.router import router as notification_router


async def notification_context(request: Request, factory=Depends(get_session_factory)):
    # Share the request's factory, never its open transaction, with the post-commit middleware.
    if request.method in ("POST", "PUT", "PATCH", "DELETE") or request.url.path.endswith("/export"):
        request.state.notification_factory = factory


# Production không công khai tài liệu API (/docs, /redoc, /openapi.json).
docs_urls = {"docs_url": None, "redoc_url": None, "openapi_url": None} if settings.is_production else {}
app = FastAPI(**docs_urls, dependencies=[Depends(notification_context)], lifespan=metrics_lifespan)
# Keep burst traffic ahead of unrelated routers during simultaneous exam starts.
app.include_router(student_room_router)
app.include_router(changes_router)
app.include_router(admin_router)
app.include_router(two_factor_router)
app.include_router(activity_router)
app.include_router(client_router)

app.include_router(health_router)
app.include_router(notification_router)
app.include_router(push_router)
app.include_router(student_live_reads_router)
app.include_router(student_directory_router)
app.include_router(student_import_router)
app.include_router(student_account_router)
app.include_router(student_profile_router)
app.include_router(student_enrollment_router)
app.include_router(student_results_router)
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
app.include_router(teacher_dashboard_router)
app.include_router(teacher_classes_router)
app.include_router(teacher_archive_router)
app.include_router(class_weekly_router)
app.include_router(teacher_class_students_router)
app.include_router(teacher_class_grades_router)
app.include_router(score_forms_router)
app.include_router(teacher_reports_router)
app.include_router(teacher_promotion_router)
app.include_router(teacher_questions_router)
app.include_router(teacher_materials_router)
app.include_router(student_materials_router)
app.include_router(student_practice_router)
app.include_router(practice_import_router)
app.include_router(student_class_router)
app.include_router(student_attendance_router)
# Giám sát phải đứng trước nháp: GET /teacher/exams/published không được để GET /teacher/exams/{exam_id} bắt trước.
app.include_router(exam_monitor_router)
app.include_router(exam_drafts_router)
app.include_router(exam_bank_router)
app.include_router(exam_import_router)
app.include_router(exam_papers_router)
app.include_router(exam_keys_router)
app.include_router(student_leaderboard_router)
app.include_router(teacher_finance_router)
app.include_router(payroll_router)


# Thứ tự: middleware thêm SAU nằm ở NGOÀI. CORS phải ngoài cùng để phản hồi 500 vẫn có header CORS.
app.add_exception_handler(RequestValidationError, validation_error)
app.add_middleware(RequestLimits)
app.add_middleware(ChangeNotifications)
app.add_middleware(UnhandledErrorMiddleware)
app.add_middleware(AuditRequests)
app.add_middleware(ApiMetrics)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    # Trình duyệt khác origin chỉ đọc được Retry-After (503 khi đăng nhập dồn, 429 khi sai mật khẩu) nếu được mở ra.
    expose_headers=["Retry-After", "X-Request-ID"],
)
app.add_middleware(RequestLog)
