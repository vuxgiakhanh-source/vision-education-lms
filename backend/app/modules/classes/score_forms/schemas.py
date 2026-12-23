from decimal import Decimal
from typing import Annotated

from pydantic import BaseModel, Field, StringConstraints

Score = Annotated[Decimal, Field(ge=0, le=10, decimal_places=2)]
Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]


class Items(BaseModel):
    first_item: int | None = None
    version: int
    titles: list[Title] = Field(min_length=1, max_length=50)


class Submission(BaseModel):
    items: list[int]
    previous: list[Score | None]
    scores: list[Score | None]


class FormVersion(BaseModel):
    version: int
    first_item: int


class DeleteForm(FormVersion):
    confirmed_students: int = Field(default=0, ge=0)


class Close(FormVersion):
    present: list[int]


class RenameItem(FormVersion):
    title: Title
