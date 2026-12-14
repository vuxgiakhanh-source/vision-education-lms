from fastapi import APIRouter, Depends, Form, HTTPException, Response, UploadFile

from app.core.clock import center_local_now
from app.core.dependencies import require_teacher_access
from app.database.database import DbSession
from .exceptions import ImportProblem
from .repository import ImportRepository
from .schemas import ImportResult
from .service import ImportService

router = APIRouter(prefix="/teacher/students", dependencies=[Depends(require_teacher_access)])


@router.get("")
def directory(db: DbSession, response: Response):
    response.headers["Cache-Control"] = "no-store"
    return ImportRepository(db).directory(center_local_now())


@router.get("/imports/template")
def template(db: DbSession):
    return Response(ImportService(ImportRepository(db)).template(),
                    media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": 'attachment; filename="hoc-sinh.xlsx"', "Cache-Control": "no-store"})


@router.post("/imports")
def upload(file: UploadFile, db: DbSession, response: Response, fingerprint: str | None = Form(None)) -> ImportResult:
    response.headers["Cache-Control"] = "no-store"
    if not (file.filename or "").lower().endswith(".xlsx"):
        raise HTTPException(422, "Hãy chọn file Excel .xlsx.")
    data = file.file.read(2_000_001)
    if len(data) > 2_000_000:
        raise HTTPException(413, "Dung lượng tối đa 2 MB.")
    try:
        return ImportService(ImportRepository(db)).process(data, fingerprint)
    except ImportProblem as exc:
        raise HTTPException(409 if fingerprint else 422, str(exc)) from exc
