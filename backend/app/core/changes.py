"""Cross-worker refresh hints for one API container. Data always comes from the authorized GET."""
import asyncio
import json
import os
from collections import Counter
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from loguru import logger
from sqlalchemy import event
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from app.core.config import settings
from app.core.dependencies import LoginIdentity, live_identity
from app.core.enums.user_role import TEACHING_STAFF, UserRole
from app.core.realtime import event_stream, read_for_user, shared_tick

router = APIRouter()
INTERVAL = 0.2
CHECKS = round(60 / INTERVAL)
KEEPALIVE = round(9 / INTERVAL)


_COMMON = ("materials", "schedule", "classes", "class_catalog", "exams", "roster")
_TEACHER = ("directory", "monitor", "reports", "integrity", "account")
_subscribers = {}


def topics_for(path: str, actor=None, student=None, *, profile_renamed=False) -> tuple[str, ...]:
    # Only successful mutations reach here. Avoid broadcasting student activity
    # to classmates, and keep autosave/heartbeat traffic off the notification path.
    if isinstance(student, str) and student.isdecimal():
        student = int(student)
    if path == "/admin/settings":
        return ("admin_access",)
    if path == "/change-password":
        # Học sinh vừa đổi mật khẩu tạm: màn giáo viên đang hiện "chưa đổi mật khẩu" cần tải lại.
        return ("admin_sessions", "account")
    if path in ("/login", "/auth/logout", "/auth/refresh"):
        return ("admin_sessions",)
    personal = (f"personal-{student}",) if isinstance(student, int) else ()
    if path == "/teacher/exam-bank/categories":
        return ("exams",)
    if path.startswith("/teacher/exam-bank/papers/") and path.endswith("/labels") and isinstance(actor, int):
        return (f"papers-{actor}", "exams")
    if (path == "/teacher/questions/papers" or path.startswith("/teacher/exam-bank/papers/")) and isinstance(actor, int):
        return (f"papers-{actor}",)
    if path.startswith("/teacher/questions/") and isinstance(actor, int):
        return (f"questions-{actor}",)
    if path.startswith("/teacher/materials"):
        return ("materials",)
    if path.startswith("/teacher/finance/payroll/sessions/") and isinstance(actor, int):
        return ("schedule", f"finance-{actor}")
    if path.startswith("/teacher/finance/") and isinstance(actor, int):
        return (f"finance-{actor}",)
    if path == "/student/attendance/{session_id}/check-in" and isinstance(actor, int):
        return ("reports", f"attendance-{actor}")
    if path.startswith("/teacher/students"):
        if "/account/" in path and isinstance(student, int):
            extra = ("directory",) if path.endswith(("/phone", "/active")) else ()
            return ("account", f"account-{student}", *extra)
        if "/enrollment" in path:
            return ("directory", "classes", "reports", *personal)
        if path.endswith("/profile"):
            if profile_renamed and isinstance(student, int):
                return ("directory", "roster", f"profile-{student}")
            return ("directory",)
        return ("directory",)
    # The nested teacher router can expose its local route template without /teacher.
    if path.startswith(("/teacher/schedule/shifts", "/schedule/shifts")):
        return ("schedule", "classes")
    if path == "/teacher/classes/{class_id}/weekly/preview":
        return ()
    if path == "/teacher/classes/{class_id}/end":
        return ("classes", "class_catalog", "schedule", "directory", "reports", "roster", "exams")
    if path.startswith("/teacher/classes"):
        if path in ("/teacher/classes", "/teacher/classes/{class_id}", "/teacher/classes/promotion"):
            return ("classes", "class_catalog", "schedule", "directory", "reports")
        return ("classes", "schedule", "directory", "reports")
    if path.startswith("/teacher/sessions/"):
        if path.endswith("/cancel"):
            return ("schedule", "reports", "classes")
        if "/attendance" not in path:
            return ("schedule", "reports")
        if path.endswith("/note"):
            return ()
        return ("reports", *personal) if personal else ("reports", "schedule")
    if path.startswith("/schedule/") and isinstance(actor, int):
        extra = ("roster",) if path.endswith("permanent-transfers") else ()
        return ("directory", "reports", f"personal-{actor}", *extra)
    if path.startswith("/teacher/exams/") and "/imports/" not in path:
        papers = (f"papers-{actor}",) if isinstance(actor, int) else ()
        if path == "/teacher/exams/papers":
            return papers
        if path.endswith("/{exam_id}"):
            return ()
        if path.endswith("/publish") or path.startswith("/teacher/exams/papers/"):
            return ("exams", "monitor", "reports", *papers)
        return ("exams", "monitor", "reports")
    if path == "/student/exams/attempts/events":
        return ("integrity",)
    if path.startswith("/student/exams/") and path.endswith(("/start", "/submit", "/take-over")):
        if path.endswith("/submit"):
            scores = (f"scores-{actor}",) if isinstance(actor, int) else ()
            return ("monitor", "reports", *scores)
        return ("monitor", "reports") if path.endswith("/start") else ("monitor",)
    if "/score-forms/" in path:
        return ("reports",)
    if path.startswith("/student/practice/") and isinstance(actor, int):
        if path.endswith("/answers"):
            return (f"draft-{actor}",)
        if not path.endswith("/source-files"):
            return (f"practice-{actor}",)
    return ()


def _directory():
    return settings.material_storage_root.parent / ".changes"


def publish(topics: tuple[str, ...]):
    # Only server-defined names, no request data or file contents. A failed hint
    # must never turn a committed mutation into a failed HTTP response.
    try:
        root = _directory()
        root.mkdir(parents=True, exist_ok=True)
        for topic in topics:
            (root / topic).touch()
    except OSError as exc:
        logger.warning("Cannot signal changes for {}: {}", topics, type(exc).__name__)


@event.listens_for(Session, "after_commit")
def signal_bell_notices(session):
    if not session.in_nested_transaction():
        audit = session.info.pop("admin_journal", None)
        if audit:
            publish(tuple(sorted(audit)))
        ids = session.info.pop("bell_notices", None)
        if ids:
            publish(tuple(f"notices-{uid}" for uid in sorted(ids)))


@event.listens_for(Session, "after_rollback")
def clear_bell_notices(session):
    session.info.pop("admin_journal", None)
    session.info.pop("bell_notices", None)


def _submission_updates(factory, student_ids):
    # Refresh each submitter without generating a bell message for their own action.
    topics = ("monitor", "reports", *(f"scores-{uid}" for uid in sorted(student_ids)))
    publish(topics)
    return {}


def _enrollment_updates(factory, student_ids):
    # Only committed writes reach this batch. Broadcast the common revisions once,
    # keeping a separate private revision for every affected student.
    topics = ("directory", "classes", "reports", *(f"personal-{uid}" for uid in sorted(student_ids)))
    publish(topics)
    return {}


class ChangeNotifications:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope.get("method") not in ("POST", "PUT", "PATCH", "DELETE"):
            return await self.app(scope, receive, send)

        async def after_write(message):
            if message["type"] == "http.response.start" and 200 <= message["status"] < 300:
                topics = topics_for(getattr(scope.get("route"), "path", ""),
                                    scope.get("state", {}).get("login_id"),
                                    scope.get("path_params", {}).get("student_id"),
                                    profile_renamed=scope.get("state", {}).get("profile_renamed", False))
                factory = scope.get("state", {}).get("notification_factory")
                student_id = scope.get("path_params", {}).get("student_id")
                if (getattr(scope.get("route"), "path", "") == "/teacher/students/{student_id}/enrollment"
                        and str(student_id).isdecimal()):
                    await read_for_user(factory, _enrollment_updates, int(student_id))
                elif (getattr(scope.get("route"), "path", "") == "/student/exams/attempts/{attempt_id}/submit"
                      and isinstance(scope["state"].get("login_id"), int)):
                    await read_for_user(factory, _submission_updates, scope["state"]["login_id"])
                elif topics and (getattr(scope.get("route"), "path", "") == "/student/score-forms/{sid}"
                                 or scope.get("path", "").endswith(("/force-submit", "/start", "/attempts/events"))):
                    # Each successful response follows its commit. Merge only hints still waiting
                    # to be published, never join a filesystem write already in flight.
                    await shared_tick(("exam-change", factory, topics), lambda: publish(topics), 0.01)
                elif topics:
                    await run_in_threadpool(publish, topics)
            await send(message)

        await self.app(scope, receive, after_write)


def _versions(topics):
    root = os.fspath(_directory())
    result = {}
    for topic in topics:
        try:
            result[topic] = str(os.stat(os.path.join(root, topic)).st_mtime_ns)
        except FileNotFoundError:
            result[topic] = "0"
    return result


def notice_source_versions():
    # Only source revisions. Never wake the producer for its own notices-<uid> signals.
    return _versions(("monitor", "integrity", "reports", "directory", "schedule", "exams"))


@router.get("/changes/stream")
async def changes(identity: Annotated[LoginIdentity, Depends(live_identity)]):
    if identity.must_change_password or identity.role not in (
            UserRole.STUDENT, UserRole.TEACHER, UserRole.ADMIN, UserRole.TEACHING_ASSISTANT):
        raise HTTPException(403, "Không có quyền theo dõi cập nhật.")
    topics = {key: key for key in _COMMON}
    topics["notices"] = f"notices-{identity.user_id}"
    if identity.role == UserRole.ADMIN:
        topics = {key: key for key in ("admin_access", "directory", "admin_sessions", "admin_operations", "admin_journal")}
    elif identity.role in TEACHING_STAFF:
        topics["admin_access"] = "admin_access"
        topics.update({key: key for key in _TEACHER})
        topics["questions"] = f"questions-{identity.user_id}"
        topics["papers"] = f"papers-{identity.user_id}"
        if identity.role == UserRole.TEACHER:
            topics["finance"] = f"finance-{identity.user_id}"
    else:
        topics.update(account=f"account-{identity.user_id}", profile=f"profile-{identity.user_id}",
                      personal=f"personal-{identity.user_id}", practice=f"practice-{identity.user_id}",
                      draft=f"draft-{identity.user_id}",
                      scores=f"scores-{identity.user_id}", attendance=f"attendance-{identity.user_id}")

    async def events():
        # One filesystem read per active key per tick per worker. Keep only
        # subscription counts while idle, never a DB connection or a request.
        loop = asyncio.get_running_loop()
        teacher = identity.role in TEACHING_STAFF
        # Teachers watch a small fixed set. Never rescan all personal files at their faster cadence.
        group = loop, teacher
        active = _subscribers.setdefault(group, Counter())
        active.update(topics.values())
        try:
            previous = None
            cadence = INTERVAL / 3 if teacher else INTERVAL
            checks = CHECKS - identity.user_id % max(1, CHECKS // 10)
            for step in range(checks * (3 if teacher else 1)):
                interval = cadence if step else 0.025
                snapshot = await shared_tick(("changes", _directory(), teacher, interval),
                                             lambda: _versions(active.copy()), interval)
                versions = {name: snapshot[key] for name, key in topics.items()}
                if versions != previous:
                    yield f"data: {json.dumps(versions)}\n\n"
                    previous = versions
                elif step % (KEEPALIVE * (3 if teacher else 1)) == 0:
                    yield ": keepalive\n\n"
        finally:
            for key in topics.values():
                active[key] -= 1
                if not active[key]:
                    del active[key]
            if not active:
                _subscribers.pop(group, None)

    return event_stream(events())
