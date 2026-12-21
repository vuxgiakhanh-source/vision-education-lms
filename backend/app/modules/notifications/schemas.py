from typing import Annotated

from pydantic import BaseModel, Field

PAGE_SIZE = 20


class ReadRequest(BaseModel):
    ids: list[Annotated[int, Field(strict=True, gt=0, le=2147483647)]] = Field(min_length=1, max_length=PAGE_SIZE)


class Notice(BaseModel):
    id: int
    topic: str
    title: str | None = None
    body: str | None = None
    href: str | None = None
    created_at: str
    is_read: bool


class History(BaseModel):
    items: list[Notice]
    unread: bool
    more: bool
