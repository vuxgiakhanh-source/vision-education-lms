from typing import Annotated

from fastapi import Depends, HTTPException
from sqlalchemy import select

from app.core.dependencies import assigned_assistant
from app.database.database import DbSession
from app.models.classroom import Class


def allowed_classes(db: DbSession, assistant: Annotated[int | None, Depends(assigned_assistant)]):
    if assistant is None:
        return None
    with db.begin():
        return set(db.scalars(select(Class.id).where(Class.assistant_id == assistant)))


ClassScope = Annotated[set[int] | None, Depends(allowed_classes)]


def require_class(class_id: int, scope: ClassScope):
    if scope is not None and class_id not in scope:
        raise HTTPException(404, "Không tìm thấy lớp học.")
