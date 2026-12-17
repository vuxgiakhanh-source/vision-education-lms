from typing import Annotated

from fastapi import APIRouter, Depends, Response

from app.core.dependencies import require_teacher_access
from app.core.http_errors import mapped_error_route
from app.database.database import DbSession

from .exceptions import PromotionConflict
from .repository import PromotionRepository
from .schemas import PromoteStudents, PromotionPreview, PromotionResult
from .service import PromotionService

router = APIRouter(
    prefix="/teacher/classes/promotion", dependencies=[Depends(require_teacher_access)],
    route_class=mapped_error_route({PromotionConflict: 409}),
)


def get_service(db: DbSession) -> PromotionService:
    return PromotionService(PromotionRepository(db))


Service = Annotated[PromotionService, Depends(get_service)]


@router.get("")
def preview_promotion(service: Service, response: Response) -> PromotionPreview:
    response.headers["Cache-Control"] = "no-store"
    return service.preview()


@router.post("")
def promote_students(request: PromoteStudents, service: Service) -> PromotionResult:
    return service.promote(request)
