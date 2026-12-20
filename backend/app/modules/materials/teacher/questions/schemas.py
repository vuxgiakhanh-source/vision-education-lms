from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class Question(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, from_attributes=True)
    grade: Literal["10", "11", "12"]
    topic: str = Field(min_length=1, max_length=200)
    level: Literal["Nhận biết", "Thông hiểu", "Vận dụng", "Vận dụng cao"]
    content: str = Field(min_length=1, max_length=15000)
    answer: str = Field(max_length=15000)
    version: int = Field(ge=0, le=2147483646)


class SavedQuestion(Question):
    id: str


class QuestionSelection(BaseModel):
    id: UUID
    version: int = Field(ge=1)


class CreateBankPaper(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    title: str = Field(min_length=1, max_length=255)
    client_key: UUID
    questions: list[QuestionSelection] = Field(min_length=1, max_length=100)
