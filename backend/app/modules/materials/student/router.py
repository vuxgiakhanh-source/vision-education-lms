from typing import Annotated

from fastapi import APIRouter, Depends, Path, Response
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import settings
from app.core.dependencies import LoginIdentity, live_identity, require_student_access
from app.core.realtime import read_for_user
from app.core.http_errors import mapped_error_route
from app.database.database import DbSession, get_session_factory

from ..exceptions import MaterialNotFound
from .repository import StudentMaterialRepository
from .schemas import StudentMaterialLibrary
from .service import StudentMaterialService


router = APIRouter(prefix="/student/materials", route_class=mapped_error_route({MaterialNotFound: 404}))
StudentId = Annotated[int, Depends(require_student_access)]


def get_service(db: DbSession) -> StudentMaterialService:
    return StudentMaterialService(StudentMaterialRepository(db), settings.material_storage_root)


Service = Annotated[StudentMaterialService, Depends(get_service)]


def _libraries(factory, student_ids):
    with factory() as db:
        return get_service(db).libraries(student_ids)


@router.get("")
async def list_materials(
    identity: Annotated[LoginIdentity, Depends(live_identity)],
    factory: Annotated[sessionmaker[Session], Depends(get_session_factory)],
    response: Response,
) -> StudentMaterialLibrary:
    response.headers["Cache-Control"] = "no-store"
    return await read_for_user(factory, _libraries, require_student_access(identity))


@router.get("/{material_id}/content")
def download_material(material_id: Annotated[int, Path(gt=0)], student_id: StudentId, service: Service) -> FileResponse:
    name, path = service.open(student_id, material_id)
    return FileResponse(path, media_type="application/octet-stream", filename=name,
                        headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"})
