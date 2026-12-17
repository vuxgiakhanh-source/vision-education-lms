from fastapi import APIRouter, Depends, Form, HTTPException, Response, UploadFile

from app.core.dependencies import require_teacher_access
from app.database.database import DbSession
from .exceptions import ImportProblem, StudentClassUnavailable, StudentPhoneTaken
from .repository import ImportRepository
from .schemas import CreatedStudent, CreateStudentRequest, ImportResult, StudentCreateOptions
from .service import ImportService

router = APIRouter(prefix="/teacher/students", dependencies=[Depends(require_teacher_access)])


@router.get("/create-options")
def create_options(db: DbSession, response: Response) -> StudentCreateOptions:
    response.headers["Cache-Control"] = "no-store"
    return ImportService(ImportRepository(db)).create_options()


@router.post("", status_code=201)
def create_student(request: CreateStudentRequest, db: DbSession) -> CreatedStudent:
    try:
        return CreatedStudent(id=ImportService(ImportRepository(db)).create_student(request))
    except StudentPhoneTaken as exc:
        raise HTTPException(409, "Số điện thoại đã tồn tại") from exc
    except StudentClassUnavailable as exc:
        raise HTTPException(409, str(exc)) from exc


@router.get("/imports/template")
def template(db: DbSession):
    return Response(ImportService(ImportRepository(db)).template(),
                    media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": 'attachment; filename="hoc-sinh.xlsx"', "Cache-Control": "no-store"})


@router.post("/imports")
def upload(file: UploadFile, db: DbSession, response: Response, teacher_id: int = Depends(require_teacher_access),
           fingerprint: str | None = Form(None)) -> ImportResult:
    response.headers["Cache-Control"] = "no-store"
    if not (file.filename or "").lower().endswith(".xlsx"):
        raise HTTPException(422, "Hãy chọn file Excel .xlsx.")
    data = file.file.read(2_000_001)
    if len(data) > 2_000_000:
        raise HTTPException(413, "Dung lượng tối đa 2 MB.")
    try:
        return ImportService(ImportRepository(db)).process(data, fingerprint, teacher_id)
    except ImportProblem as exc:
        raise HTTPException(409 if fingerprint else 422, str(exc)) from exc
