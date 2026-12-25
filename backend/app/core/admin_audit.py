"""Request metadata only. Never record request bodies, query strings or credentials."""
from contextvars import copy_context

from app.core.logger import logger
from app.core.realtime import grouped_write
from app.core.activity import record

AREAS = {"reports": "Báo cáo", "notifications": "Thông báo",
         "students": "Học sinh", "classes": "Lớp học", "sessions": "Buổi học",
         "attendance": "Điểm danh", "schedule": "Lịch học", "exams": "Kỳ thi",
         "exam-bank": "Kho đề", "score-forms": "Điểm số", "materials": "Tài liệu",
         "questions": "Câu hỏi", "practice": "Tự luyện", "finance": "Tài chính"}
ACTIONS = {"publish": "Phát hành", "submit": "Nộp bài", "start": "Bắt đầu", "take-over": "Đổi thiết bị",
           "reset-password": "Đặt lại mật khẩu", "active": "Đổi trạng thái", "phone": "Đổi số đăng nhập",
           "cancel": "Hủy", "reschedule": "Dời lịch", "force-submit": "Thu bài", "check-in": "Điểm danh"}
METHODS = {"POST": "Tạo / thực hiện", "PUT": "Cập nhật", "PATCH": "Chỉnh sửa", "DELETE": "Xóa", "GET": "Xuất dữ liệu"}


def write(factory, uid, role, area, action, target, status, ip):
    try:
        with factory() as db:
            record(db, uid, role, area, action, target, status, ip)
            db.commit()
    except Exception:
        logger.error("Không ghi được nhật ký thao tác {}.", area)


def write_group(factory, items):
    with factory() as db:
        try:
            for context, args in items:
                context.run(record, db, *args)
            db.flush()
        except Exception:
            db.rollback()
            for context, args in items:
                context.run(write, factory, *args)
        else:
            try:
                db.commit()
            except Exception:
                logger.error("Không xác định được kết quả ghi {} nhật ký.", len(items))
    return [None] * len(items)


class AuditRequests:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        path = scope.get("path", "")
        method = scope.get("method")
        if (method not in METHODS or (method == "GET" and not path.endswith("/export")) or
                path in ("/auth/refresh", "/activity/pulse", "/client-errors", "/notifications/push") or
                (path.startswith("/student/") and path.endswith(("/heartbeat", "/answers", "/events", "/sync", "/progress")))):
            return await self.app(scope, receive, send)
        status = 500

        async def observe(message):
            nonlocal status
            if message["type"] == "http.response.start":
                status = message["status"]
            await send(message)

        try:
            await self.app(scope, receive, observe)
        except BaseException:
            status = 500
            raise
        finally:
            state = scope.get("state", {})
            factory = state.get("notification_factory")
            route = getattr(scope.get("route"), "path", "")
            if factory and route and not state.get("audited") and not (route.startswith("/admin/") and status < 400):
                parts = route.strip("/").split("/")
                key = parts[1] if len(parts) > 1 and parts[0] in ("teacher", "student") else parts[0]
                area = AREAS.get(key, "Quản trị" if key == "admin" else "Tài khoản" if key in
                                 ("auth", "login", "change-password") else "Khác")
                action = {"/login": "Đăng nhập", "/auth/logout": "Đăng xuất",
                          "/admin/journal/export": "Yêu cầu xuất Excel",
                          "/teacher/exams/papers/{paper_id}/answers": "Sửa đáp án đề thi",
                          "/teacher/exams/{exam_id}/answer-key": "Sửa đáp án kỳ thi",
                          "/change-password": "Đổi mật khẩu"}.get(route, ACTIONS.get(parts[-1], METHODS[method]))
                if "attendance" in parts:
                    area = "Điểm danh"
                elif "grades" in parts:
                    area = "Điểm số"
                target = route
                if route == "/login" and state.get("attempted_account"):
                    target = f"Tài khoản #{state['attempted_account']}"
                if route == "/auth/logout" and state.get("session_owner"):
                    target = f"Phiên tài khoản #{state['session_owner']}"
                for name, val in scope.get("path_params", {}).items():
                    if str(val).isdecimal():
                        target = target.replace("{" + name + "}", str(val))
                actor = state.get("audit_id", state.get("login_id"))
                args = (actor, state.get("login_role"), area, action, target[:255],
                        status, (scope.get("client") or (None,))[0])
                try:
                    await grouped_write(factory, write_group, (copy_context(), args))
                except Exception:
                    logger.error("Không ghi được nhật ký thao tác {}.", area)
