from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Path, Query, Request, Response, status
from sqlalchemy.orm import Session, sessionmaker
from starlette.concurrency import run_in_threadpool

from app.core.config import settings
from app.core.dependencies import LoginIdentity, live_identity, require_student_access
from app.core.http_errors import mapped_error_route
from app.core.realtime import read_for_user
from app.core.responses import private_json
from app.database.database import DbSession, get_session_factory
from app.modules.exams.domain.exceptions import InvalidAnswers
from app.modules.exams.source_files.responses import image_response, pdf_response
from app.modules.exams.teacher.papers.router import PaperRoute, get_paper_service
from app.modules.exams.teacher.papers.schemas import (
    CreatePaperRequest,
    CreatePaperResponse,
)
from app.modules.exams.teacher.papers.service import PaperService

from .exceptions import (
    PracticeAttemptClosed,
    PracticeKeyConflict,
    PracticeLabelConflict,
    PracticeNotFound,
    PracticePaperClosed,
    PracticeVersionConflict,
)
from .repository import StudentPracticeRepository
from .schemas import (
    BankQuestion,
    EditPersonalLabels,
    PracticeBank,
    CollectionRequest,
    EditAnswerKey,
    PendingRandom,
    PracticeAttemptState,
    PracticeHistoryItem,
    PracticeSaveRequest,
    PracticeSaveResponse,
    PracticeSubmitRequest,
    QuestionAction,
    QuestionSummary,
    RandomDraw,
    ReplaceCollection,
    RandomReview,
    StandaloneQuestion,
    StudentPracticePapers,
)
from .service import StudentPracticeService

router = APIRouter(prefix="/student/practice", route_class=mapped_error_route({
    PracticeNotFound: status.HTTP_404_NOT_FOUND,
    PracticePaperClosed: status.HTTP_410_GONE,
    PracticeAttemptClosed: status.HTTP_410_GONE,
    PracticeVersionConflict: status.HTTP_409_CONFLICT,
    PracticeLabelConflict: status.HTTP_409_CONFLICT,
    PracticeKeyConflict: status.HTTP_409_CONFLICT,
    InvalidAnswers: status.HTTP_422_UNPROCESSABLE_CONTENT,
}))
StudentId = Annotated[int, Depends(require_student_access)]
AttemptId = Annotated[int, Path(gt=0)]
Factory = Annotated[sessionmaker[Session], Depends(get_session_factory)]


async def attempt_owner(request: Request, identity: Annotated[LoginIdentity, Depends(live_identity)]) -> int:
    request.state.login_id = require_student_access(identity)
    return identity.user_id


Owner = Annotated[int, Depends(attempt_owner)]


def get_service(db: DbSession) -> StudentPracticeService:
    return StudentPracticeService(StudentPracticeRepository(db), settings.exam_source_storage_root)


Service = Annotated[StudentPracticeService, Depends(get_service)]


personal = APIRouter(route_class=PaperRoute)


@personal.post("/papers", status_code=201)
def save_personal_paper(
    request: CreatePaperRequest, student_id: StudentId, service: Annotated[PaperService, Depends(get_paper_service)],
) -> CreatePaperResponse:
    paper_id, missing = service.create(student_id, request.model_copy(update={"visibility": "bank"}))
    return CreatePaperResponse(paper_id=paper_id, missing=missing)


@personal.post("/questions", status_code=201)
def add_standalone_question(
    request: StandaloneQuestion, student_id: StudentId, service: Annotated[PaperService, Depends(get_paper_service)],
) -> CreatePaperResponse:
    classification = request.model_dump(include={"grade", "chapter", "topic"}, exclude_none=True)
    paper_id, missing = service.create(
        student_id, request.model_copy(update={"visibility": "private"}), classification=classification,
    )
    return CreatePaperResponse(paper_id=paper_id, missing=missing)


router.include_router(personal)


@router.get("/question-summary")
def question_summary(student_id: StudentId, service: Service, response: Response,
                     days: Annotated[int, Query(ge=1, le=366)] = 30) -> list[QuestionSummary]:
    response.headers["Cache-Control"] = "no-store"
    return service.summary(student_id, days)


@router.post("/collections", status_code=204)
def save_collection(request: CollectionRequest, student_id: StudentId, service: Service) -> None:
    service.save_collection(student_id, request)


@router.put("/collections/{key}", status_code=204)
def replace_collection(key: UUID, request: ReplaceCollection, student_id: StudentId, service: Service) -> None:
    service.replace_collection(student_id, key, request.replacement)


@router.delete("/collections/{key}", status_code=204)
def remove_collection(key: UUID, student_id: StudentId, service: Service) -> None:
    service.remove_collection(student_id, key)


@router.get("/random/current")
def pending_draw(student_id: StudentId, service: Service, response: Response) -> PendingRandom | None:
    response.headers["Cache-Control"] = "no-store"
    return service.pending_draw(student_id)


@router.post("/random/current")
def start_draw(request: RandomDraw, student_id: StudentId, service: Service) -> PendingRandom:
    return service.start_draw(student_id, request)


@router.delete("/papers/{paper_id}", status_code=204)
def remove_personal_paper(paper_id: Annotated[int, Path(gt=0)], student_id: StudentId, service: Service) -> None:
    service.remove_paper(student_id, paper_id)


@router.get("/categories")
def paper_categories(student_id: StudentId, service: Service) -> list[str]:
    return service.categories()


@router.put("/papers/{paper_id}/labels", status_code=204)
def edit_personal_labels(paper_id: Annotated[int, Path(gt=0)], change: EditPersonalLabels,
                         student_id: StudentId, service: Service) -> None:
    service.edit_labels(student_id, paper_id, change)


@router.put("/papers/{paper_id}/answer-key/{qid}")
def edit_answer_key(paper_id: Annotated[int, Path(gt=0)], qid: Annotated[str, Path(max_length=64)],
                    change: EditAnswerKey, student_id: StudentId, service: Service, response: Response) -> dict:
    response.headers["Cache-Control"] = "no-store"
    return service.edit_key(student_id, paper_id, qid, change)


@router.get("/question-bank")
def question_bank(student_id: StudentId, service: Service, response: Response) -> PracticeBank:
    response.headers["Cache-Control"] = "no-store"
    return service.question_bank(student_id)


@router.get("/questions")
def questions(student_id: StudentId, service: Service, response: Response) -> list[BankQuestion]:
    response.headers["Cache-Control"] = "no-store"
    return service.bank(student_id)


@router.post("/questions/{paper_id}/{qid}")
def question_action(paper_id: int, qid: str, request: QuestionAction, student_id: StudentId,
                    service: Service, response: Response) -> dict:
    response.headers["Cache-Control"] = "no-store"
    return service.question_action(student_id, paper_id, qid, request)


@router.get("/questions/{paper_id}/file")
def question_file(paper_id: int, student_id: StudentId, service: Service) -> Response:
    return pdf_response(service.source_pdf(service.bank_source(student_id, paper_id)))


@router.get("/questions/{paper_id}/image")
def question_image(paper_id: int, reference: Annotated[str, Query(max_length=512)], student_id: StudentId,
                   service: Service) -> Response:
    return image_response(*service.source_image(service.bank_source(student_id, paper_id), reference))


@router.get("/history/random/{set_id}")
def random_review(set_id: Annotated[int, Path(gt=0)], student_id: StudentId, service: Service,
                  response: Response) -> list[RandomReview]:
    response.headers["Cache-Control"] = "private, no-store"
    return service.random_review(student_id, set_id)


@router.get("/history/extended")
def extended_history(student_id: StudentId, service: Service, response: Response,
                     days: Annotated[int, Query(ge=1, le=366)]) -> list[PracticeHistoryItem]:
    response.headers["Cache-Control"] = "no-store"
    return service.history(student_id, days)


@router.get("/history", response_model=list[PracticeHistoryItem])
async def practice_history(student_id: Owner, factory: Factory, request: Request) -> Response:
    history = await read_for_user(factory, _practice_histories, student_id)
    if history is None:
        history = await run_in_threadpool(_settled_history, factory, student_id)
    return private_json(request, history)


def _practice_histories(factory, student_ids):
    with factory() as db:
        return get_service(db).history_group(student_ids)


def _settled_history(factory, student_id):
    with factory() as db:
        return get_service(db).history(student_id)


@router.get("/papers", response_model=StudentPracticePapers)
async def list_papers(student_id: Owner, factory: Factory, request: Request) -> Response:
    library = await read_for_user(factory, _read_libraries, student_id)
    if library is None:
        library = await run_in_threadpool(_settle_library, factory, student_id)
    return private_json(request, library)


def _read_libraries(factory, student_ids):
    with factory() as db:
        return get_service(db).libraries(student_ids)


def _settle_library(factory, student_id):
    with factory() as db:
        return get_service(db).papers(student_id)


@router.post("/papers/{paper_id}/attempts")
def start_attempt(
    paper_id: Annotated[int, Path(gt=0)], student_id: StudentId, service: Service, response: Response,
    duration: Annotated[int | None, Query(ge=1, le=1440)] = None,
) -> PracticeAttemptState:
    response.headers["Cache-Control"] = "no-store"
    return service.start(student_id, paper_id, duration)


def _visible_states(factory, pairs):
    with factory() as db:
        return get_service(db).visible_states(pairs)


def _settled_state(factory, student_id, attempt_id):
    with factory() as db:
        return get_service(db).get(student_id, attempt_id)


@router.get("/attempts/{attempt_id}", response_model=PracticeAttemptState)
async def get_attempt(attempt_id: AttemptId, student_id: Owner, factory: Factory, request: Request) -> Response:
    state = await read_for_user(factory, _visible_states, (student_id, attempt_id))
    if state is None:
        state = await run_in_threadpool(_settled_state, factory, student_id, attempt_id)
    return private_json(request, state)


@router.put("/attempts/{attempt_id}/answers")
def save_answers(
    attempt_id: AttemptId, request: PracticeSaveRequest, student_id: Owner, factory: Factory,
) -> PracticeSaveResponse:
    with factory() as db:
        return get_service(db).save(student_id, attempt_id, request)


@router.post("/attempts/{attempt_id}/submit")
def submit_attempt(
    attempt_id: AttemptId, request: PracticeSubmitRequest, student_id: Owner, factory: Factory, response: Response,
) -> PracticeAttemptState:
    response.headers["Cache-Control"] = "no-store"
    with factory() as db:
        return get_service(db).submit(student_id, attempt_id, request)


# Tệp và ảnh đề trả giống phòng thi (cùng cách gửi qua Nginx), chỉ khác cách xác minh quyền.
@router.get("/attempts/{attempt_id}/paper-file")
def get_paper_file(attempt_id: AttemptId, student_id: StudentId, service: Service) -> Response:
    return pdf_response(service.paper_file(student_id, attempt_id))


@router.get("/attempts/{attempt_id}/paper-image")
def get_paper_image(
    attempt_id: AttemptId, reference: Annotated[str, Query(min_length=1, max_length=255)],
    student_id: StudentId, service: Service,
) -> Response:
    return image_response(*service.paper_image(student_id, attempt_id, reference))
