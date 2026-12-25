from typing import Annotated

from pydantic import BaseModel, Field, model_validator

PAGE_SIZE = 20


NoticeId = Annotated[int, Field(strict=True, gt=0, le=2147483647)]


class ReadRequest(BaseModel):
    """Either the chosen notices, or every notice up to the newest one the reader has seen."""
    ids: list[NoticeId] | None = Field(None, min_length=1, max_length=PAGE_SIZE)
    up_to: NoticeId | None = None

    @model_validator(mode="after")
    def one_choice(self):
        if (self.ids is None) == (self.up_to is None):
            raise ValueError("Chọn thông báo cần đánh dấu hoặc đánh dấu tất cả.")
        return self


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
    unread: int
    more: bool
