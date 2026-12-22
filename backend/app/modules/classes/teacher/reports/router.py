from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Path, Query, Request, Response

from app.core.dependencies import require_teacher_access
from app.core.responses import private_json
from app.database.database import DbSession
from app.modules.classes.teacher.access import ClassScope, require_class
from app.modules.classes.teacher.attendance.router import (
    MONTH_PATTERN,
    XLSX,
    get_teacher_attendance_service,
)
from app.modules.classes.teacher.attendance.service import TeacherAttendanceService

from . import export as files
from .repository import ReportRepository
from .service import ReportService

router = APIRouter(prefix="/teacher/reports")


@router.get("/classes", dependencies=[Depends(require_class)])
def report(db: DbSession, request: Request, teacher_id: Annotated[int, Depends(require_teacher_access)],
           attendance: Annotated[TeacherAttendanceService, Depends(get_teacher_attendance_service)],
           month: Annotated[str, Query(pattern=MONTH_PATTERN)], class_id: Annotated[int, Query(gt=0)],
           export: bool = False, summary: bool = False):
    with db.begin():
        data = ReportService(ReportRepository(db), attendance).get(teacher_id, month, class_id, summary=summary)
    if data is None:
        raise HTTPException(404, "Không tìm thấy lớp học.")
    if export:
        return Response(files.month_summary(data["current"]), media_type=XLSX, headers={
            "Cache-Control": "no-store", "Content-Disposition": f'attachment; filename="bao-cao-{month}.xlsx"'})
    return private_json(request, data)


@router.get("/classes/weeks")
def teaching_weeks(db: DbSession, scope: ClassScope, teacher_id: Annotated[int, Depends(require_teacher_access)],
                   class_id: Annotated[list[int] | None, Query()] = None):
    if scope is not None:
        class_id = sorted(scope.intersection(class_id) if class_id else scope)
    with db.begin():
        return ReportRepository(db).teaching_weeks(class_id)


@router.get("/classes/export")
def download_report(db: DbSession, scope: ClassScope, teacher_id: Annotated[int, Depends(require_teacher_access)],
                    attendance: Annotated[TeacherAttendanceService, Depends(get_teacher_attendance_service)],
                    class_id: Annotated[list[int], Query(min_length=1)], month: Annotated[str, Query(pattern=MONTH_PATTERN)],
                    sections: Annotated[list[Literal["grades", "attendance", "notes"]], Query(min_length=1)],
                    file_type: Literal["xlsx", "pdf"], session_id: Annotated[int | None, Query(gt=0)] = None,
                    week: Annotated[int | None, Query(gt=0)] = None):
    ids = sorted(set(class_id))
    if ids[0] < 0 or (ids[0] == 0 and len(ids) > 1):
        raise HTTPException(422, "Danh sách lớp không hợp lệ.")
    all_classes = ids == [0]
    if scope is not None:
        if all_classes:
            ids = sorted(scope)
        if not ids or not scope.issuperset(ids):
            raise HTTPException(404, "Không tìm thấy lớp học.")
    single = ids[0] if not all_classes and len(ids) == 1 else None
    if (week is not None and single) or (not single and session_id is not None):
        raise HTTPException(422, "Phạm vi lớp không phù hợp với buổi học.")
    with db.begin():
        service = ReportService(ReportRepository(db), attendance)
        data = (service.export_data(teacher_id, single, month, session_id, sections) if single
                else service.export_all(teacher_id, month, week, sections, ids if ids[0] else None))
    if data is None:
        raise HTTPException(404, "Không tìm thấy lớp hoặc buổi học.")
    try:
        content = files.pdf(*data) if file_type == "pdf" else files.excel(*data)
    except FileNotFoundError:
        raise HTTPException(503, "Máy chủ thiếu phông chữ PDF. Vui lòng chọn Excel.") from None
    name = f"bao-cao-{single or 'multi'}-{session_id or week or month}.{file_type}"
    return Response(content, media_type="application/pdf" if file_type == "pdf" else XLSX, headers={
        "Cache-Control": "no-store", "Content-Disposition": f'attachment; filename="{name}"'})


@router.get("/classes/{class_id}/sessions/{session_id}/grades", dependencies=[Depends(require_class)])
def session_grades(db: DbSession, response: Response, teacher_id: Annotated[int, Depends(require_teacher_access)],
                   attendance: Annotated[TeacherAttendanceService, Depends(get_teacher_attendance_service)],
                   class_id: Annotated[int, Path(gt=0)], session_id: Annotated[int, Path(gt=0)]):
    with db.begin():
        data = ReportService(ReportRepository(db), attendance).session_grades(teacher_id, class_id, session_id)
    if data is None:
        raise HTTPException(404, "Không tìm thấy buổi học trong lớp.")
    response.headers["Cache-Control"] = "no-store"
    return data
