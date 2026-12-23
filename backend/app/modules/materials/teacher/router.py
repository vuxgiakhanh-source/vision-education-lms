from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, File, Form, Path, Response, UploadFile
from fastapi.responses import FileResponse

from app.core.config import settings
from app.core.dependencies import require_teacher_access
from app.core.http_errors import mapped_error_route
from app.database.database import DbSession
from app.core.system_settings import options

from ..exceptions import MaterialNotFound
from ..repository import MaterialRepository
from ..schemas import MaterialInfo, MaterialKind
from .exceptions import (
    InvalidFolder,
    InvalidMaterialFile,
    InvalidMaterialInfo,
    MaterialConflict,
    MaterialTooLarge,
)
from .schemas import FolderTree, UpdateMaterial
from .service import MaterialService

router = APIRouter(
    prefix="/teacher/materials", dependencies=[Depends(require_teacher_access)],
    route_class=mapped_error_route({
        InvalidFolder: 422, InvalidMaterialInfo: 422, MaterialNotFound: 404, MaterialConflict: 409,
        MaterialTooLarge: 413, InvalidMaterialFile: 415,
    }),
)


def get_service(db: DbSession) -> MaterialService:
    return MaterialService(MaterialRepository(db), settings.material_storage_root)


Service = Annotated[MaterialService, Depends(get_service)]
MaterialId = Annotated[int, Path(gt=0)]
Grade = Literal["10", "11", "12"]


Scope = Literal["questions", "documents"]
Owner = Annotated[int, Depends(require_teacher_access)]


@router.get("/folders/{scope}")
def get_tree(scope: Scope, owner: Owner, service: Service, response: Response) -> FolderTree:
    response.headers["Cache-Control"] = "no-store"
    return service.read_tree(owner, scope)


@router.put("/folders/{scope}")
def save_tree(scope: Scope, tree: FolderTree, owner: Owner, service: Service) -> FolderTree:
    return service.save_tree(owner, scope, tree)


@router.get("")
def list_materials(grade: Grade, service: Service, response: Response) -> list[MaterialInfo]:
    response.headers["Cache-Control"] = "no-store"
    return service.list_materials(int(grade))


@router.post("", status_code=201)
def upload_material(
    teacher_id: Annotated[int, Depends(require_teacher_access)],
    service: Service,
    file: Annotated[UploadFile, File()],
    upload_id: Annotated[UUID, Form()],
    grade: Annotated[Grade, Form()],
    kind: Annotated[MaterialKind, Form()],
    description: Annotated[str, Form(max_length=250)] = "",
    teaching_week: Annotated[int | None, Form(ge=1, le=1000)] = None,
    topic: Annotated[str | None, Form(max_length=100)] = None,
    is_reference: Annotated[bool, Form()] = False,
) -> MaterialInfo:
    with service.repo.transaction():
        limit = options(service.repo.db).material_mb
    if file.size is not None and file.size > limit * 1_000_000:
        raise MaterialTooLarge(f"Tài liệu vượt quá giới hạn {limit} MB.")
    return service.upload(
        teacher_id, file.file, file.filename, upload_id=upload_id, grade=int(grade), kind=kind, description=description,
        teaching_week=teaching_week, topic=topic, is_reference=is_reference,
    )


@router.put("/{material_id}/content")
def replace_material_file(
    material_id: MaterialId,
    service: Service,
    file: Annotated[UploadFile, File()],
    upload_id: Annotated[UUID, Form()],
    previous_updated_at: Annotated[datetime, Form()],
) -> MaterialInfo:
    with service.repo.transaction():
        limit = options(service.repo.db).material_mb
    if file.size is not None and file.size > limit * 1_000_000:
        raise MaterialTooLarge(f"Tài liệu vượt quá giới hạn {limit} MB.")
    return service.replace(
        material_id, file.file, file.filename, upload_id=upload_id, previous_updated_at=previous_updated_at,
    )


@router.put("/{material_id}", status_code=204)
def update_material(material_id: MaterialId, request: UpdateMaterial, service: Service) -> None:
    service.update(material_id, request)


@router.delete("/{material_id}", status_code=204)
def delete_material(material_id: MaterialId, service: Service) -> None:
    service.delete(material_id)


@router.get("/{material_id}/content")
def download_material(material_id: MaterialId, service: Service) -> FileResponse:
    name, path = service.open(material_id)
    # Luôn gửi dạng tải xuống: tệp do người dùng đưa lên không được mở như trang web của LMS.
    return FileResponse(path, media_type="application/octet-stream", filename=name,
                        headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"})
