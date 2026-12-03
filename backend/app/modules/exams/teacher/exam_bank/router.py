from typing import Annotated

from fastapi import APIRouter, Depends

from app.core.dependencies import require_teacher_access
from app.database.database import DbSession

from .repository import ExamBankRepository
from .schemas import ExamPaperChoice
from .service import ExamBankService


exam_bank_router = APIRouter(prefix="/teacher/exam-bank")


def get_exam_bank_service(db: DbSession) -> ExamBankService:
    return ExamBankService(ExamBankRepository(db))


@exam_bank_router.get("/papers")
def list_exam_paper_choices(
    teacher_id: Annotated[int, Depends(require_teacher_access)],
    service: Annotated[ExamBankService, Depends(get_exam_bank_service)],
) -> list[ExamPaperChoice]:
    return service.list_paper_choices(teacher_id)
