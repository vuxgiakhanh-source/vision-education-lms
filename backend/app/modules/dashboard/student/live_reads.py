from base64 import b64encode
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response

from app.core.dependencies import LoginIdentity, live_identity, require_student_access
from app.core.realtime import read_for_user
from app.core.responses import private_json
from app.database.database import get_session_factory
from app.modules.exams.student.leaderboard.repository import LeaderboardRepository
from app.modules.exams.student.leaderboard.service import LeaderboardService
from app.modules.exams.student.room.router import get_room_service
from app.modules.materials.student.router import get_service as get_material_service
from app.modules.notifications.repository import NotificationRepository
from app.modules.notifications.service import NotificationService
from app.modules.practice.student.router import get_service as get_practice_service

router = APIRouter(prefix="/student")

Part = Literal["exams", "leaderboard", "statistics", "papers", "practice_attempt", "history",
               "notifications", "materials", "review_pdf", "review_pdf_sha256"]
INLINE_LIMIT = 64 * 1024


@router.get("/live-reads")
async def live_reads(
    request: Request,
    identity: Annotated[LoginIdentity, Depends(live_identity)],
    part: Annotated[list[Part], Query(min_length=1, max_length=9)],
    review_exam_id: Annotated[int | None, Query(gt=0)] = None,
    review_attempt_id: Annotated[int | None, Query(gt=0)] = None,
    class_id: Annotated[int | None, Query(gt=0)] = None,
    exam_id: Annotated[int | None, Query(gt=0)] = None,
    limit: Annotated[int, Query(ge=3, le=500)] = 30,
    attempt_id: Annotated[int | None, Query(gt=0)] = None,
    factory=Depends(get_session_factory),
) -> Response:
    student_id = require_student_access(identity)
    parts = frozenset(part)
    if "practice_attempt" in parts and attempt_id is None:
        raise HTTPException(422, "Thiếu mã lượt tự luyện.")
    if "review_pdf" in parts and "review_pdf_sha256" in parts:
        raise HTTPException(422, "Chỉ chọn một kiểu tải đề.")
    if parts.intersection({"review_pdf", "review_pdf_sha256"}) and (review_exam_id is None or review_attempt_id is None):
        raise HTTPException(422, "Thiếu mã kỳ thi hoặc lượt thi cần xem lại.")
    data = await read_for_user(
        factory, _snapshots, (student_id, attempt_id or 0, review_attempt_id or 0),
        parts, class_id, exam_id, limit, review_exam_id,
    )
    response = private_json(request, data, compress_from=1024)
    response.headers["Cache-Control"] = "private, no-store"
    return response


def _inline_pdfs(exams, keys, review_exam_id):
    # Reuse the review route's authorization. Large files stay on the Nginx path.
    files = exams.pdf_files({(uid, rid) for uid, _, rid in keys}, review_exam_id)
    encoded = {}
    for path in set(files.values()):
        if isinstance(path, str):
            continue
        try:
            if path.stat().st_size > INLINE_LIMIT:
                continue
            with path.open("rb") as source:
                content = source.read(INLINE_LIMIT + 1)
        except OSError:
            continue
        if 0 < len(content) <= INLINE_LIMIT:
            encoded[path] = b64encode(content).decode("ascii")
    return {pair: encoded[path] for pair, path in files.items() if path in encoded}


def _snapshots(factory, keys, parts, class_id, exam_id, limit, review_exam_id):
    pairs = {(uid, pid) for uid, pid, _ in keys}
    students = {student_id for student_id, _ in pairs}
    # Keep the ordinary routes available to settle expired attempts and report
    # precise permission/not-found errors. The grouped read omits those parts.
    with factory() as db:
        exams = get_room_service(db)
        practice = get_practice_service(db)
        sections = {}
        if "materials" in parts:
            sections["materials"] = get_material_service(db).libraries(students)
        if "exams" in parts:
            sections["exams"] = exams.list_exams(students)
        if "leaderboard" in parts:
            leaderboard = LeaderboardService(LeaderboardRepository(db))
            sections["leaderboard"] = leaderboard.read_group(students, class_id, exam_id, limit)
        if "statistics" in parts:
            sections["statistics"] = exams.statistics(students)
        if "papers" in parts:
            sections["papers"] = practice.libraries(students)
        if "history" in parts:
            sections["history"] = practice.history_group(students)
        attempts = practice.visible_states(pairs) if "practice_attempt" in parts else {}
        if "notifications" in parts:
            sections["notifications"] = NotificationService(NotificationRepository(db)).histories(students, None)
        pdfs = _inline_pdfs(exams, keys, review_exam_id) if "review_pdf" in parts else {}
        digests = exams.pdf_files(
            {(uid, rid) for uid, _, rid in keys}, review_exam_id, digest_only=True,
        ) if "review_pdf_sha256" in parts else {}
        result = {}
        for key in keys:
            student_id, pid, rid = key
            pair = student_id, pid
            snapshot = {name: rows[student_id] for name, rows in sections.items() if student_id in rows}
            if pair in attempts:
                snapshot["practice_attempt"] = attempts[pair]
            if (student_id, rid) in pdfs:
                snapshot["review_pdf"] = pdfs[student_id, rid]
            if (student_id, rid) in digests:
                snapshot["review_pdf_sha256"] = digests[student_id, rid]
            result[key] = snapshot
        return result
