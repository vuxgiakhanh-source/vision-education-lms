from typing import Annotated

from fastapi import APIRouter, Depends, Form, HTTPException, Response, UploadFile

from app.core.dependencies import assigned_assistant, require_teacher_access
from app.database.database import DbSession

from .exceptions import (
    ImportProblem,
    StudentClassNotFound,
    StudentClassUnavailable,
    StudentCreationForbidden,
    StudentPhoneTaken,
)
from .repository import ImportRepository
from .schemas import (
    CreatedStudent,
    CreateStudentRequest,
    ImportResult,
    StudentCreateOptions,
)
from .service import ImportService

router = APIRouter(prefix="/teacher/students", dependencies=[Depends(require_teacher_access)])


def get_service(db: DbSession, assistant: Annotated[int | None, Depends(assigned_assistant)]):
    return ImportService(ImportRepository(db), assistant)


Service = Annotated[ImportService, Depends(get_service)]


@router.get("/create-options")
def create_options(service: Service, response: Response) -> StudentCreateOptions:
    response.headers["Cache-Control"] = "no-store"
    return service.create_options()


@router.post("", status_code=201)
def create_student(request: CreateStudentRequest, service: Service) -> CreatedStudent:
    try:
        return CreatedStudent(id=service.create_student(request))
    except StudentCreationForbidden as exc:
        raise HTTPException(403, str(exc)) from exc
    except StudentClassNotFound as exc:
        raise HTTPException(404, str(exc)) from exc
    except StudentPhoneTaken as exc:
        raise HTTPException(409, "Số điện thoại đã tồn tại") from exc
    except StudentClassUnavailable as exc:
        raise HTTPException(409, str(exc)) from exc


@router.get("/imports/template")
def template(service: Service):
    return Response(service.template(),
                    media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": 'attachment; filename="hoc-sinh.xlsx"', "Cache-Control": "no-store"})


@router.post("/imports")
def upload(file: UploadFile, service: Service, response: Response, teacher_id: int = Depends(require_teacher_access),
           fingerprint: str | None = Form(None)) -> ImportResult:
    response.headers["Cache-Control"] = "no-store"
    if not (file.filename or "").lower().endswith(".xlsx"):
        raise HTTPException(422, "Hãy chọn file Excel .xlsx.")
    data = file.file.read(2_000_001)
    if len(data) > 2_000_000:
        raise HTTPException(413, "Dung lượng tối đa 2 MB.")
    try:
        return service.process(data, fingerprint, teacher_id)
    except StudentCreationForbidden as exc:
        raise HTTPException(409 if fingerprint else 403, str(exc)) from exc
    except ImportProblem as exc:
        raise HTTPException(409 if fingerprint else 422, str(exc)) from exc
