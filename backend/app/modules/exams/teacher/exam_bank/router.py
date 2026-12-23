from typing import Annotated

from fastapi import APIRouter, Depends, Path

from app.core.dependencies import require_teacher_access
from app.core.http_errors import mapped_error_route
from app.database.database import DbSession

from .exceptions import BankLabelConflict, BankPaperMissing
from .repository import ExamBankRepository
from .schemas import BankPaper, CategoryEdit, CategoryList, EditLabels, ExamPaperChoice, HidePaper, RenamePaper
from .service import ExamBankService

exam_bank_router = APIRouter(prefix="/teacher/exam-bank", route_class=mapped_error_route({
    BankPaperMissing: 404, BankLabelConflict: 409,
}))


def get_exam_bank_service(db: DbSession) -> ExamBankService:
    return ExamBankService(ExamBankRepository(db))


@exam_bank_router.get("/categories")
def categories(
    teacher_id: Annotated[int, Depends(require_teacher_access)],
    service: Annotated[ExamBankService, Depends(get_exam_bank_service)],
) -> CategoryList:
    return service.categories()


@exam_bank_router.put("/categories")
def edit_category(
    change: CategoryEdit, teacher_id: Annotated[int, Depends(require_teacher_access)],
    service: Annotated[ExamBankService, Depends(get_exam_bank_service)],
) -> CategoryList:
    return service.edit_category(change)


@exam_bank_router.get("/papers", response_model_exclude_none=True)
def list_exam_paper_choices(
    teacher_id: Annotated[int, Depends(require_teacher_access)],
    service: Annotated[ExamBankService, Depends(get_exam_bank_service)],
) -> list[ExamPaperChoice]:
    return service.list_paper_choices(teacher_id)


@exam_bank_router.put("/papers/{paper_id}/labels")
def classify_paper(
    paper_id: int,
    change: EditLabels,
    teacher_id: Annotated[int, Depends(require_teacher_access)],
    service: Annotated[ExamBankService, Depends(get_exam_bank_service)],
) -> ExamPaperChoice:
    return service.classify(teacher_id, paper_id, change)


@exam_bank_router.put("/papers/{paper_id}/title")
def rename_paper(
    paper_id: Annotated[int, Path(gt=0)],
    change: RenamePaper,
    teacher_id: Annotated[int, Depends(require_teacher_access)],
    service: Annotated[ExamBankService, Depends(get_exam_bank_service)],
) -> ExamPaperChoice:
    return service.rename(teacher_id, paper_id, change)


@exam_bank_router.put("/papers/{paper_id}/visibility", status_code=204)
def hide_paper(
    paper_id: Annotated[int, Path(gt=0)],
    change: HidePaper,
    teacher_id: Annotated[int, Depends(require_teacher_access)],
    service: Annotated[ExamBankService, Depends(get_exam_bank_service)],
) -> None:
    service.hide(teacher_id, paper_id, change)


@exam_bank_router.get("/library")
def library(
    teacher_id: Annotated[int, Depends(require_teacher_access)],
    service: Annotated[ExamBankService, Depends(get_exam_bank_service)],
) -> list[BankPaper]:
    return service.library(teacher_id)
