from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator


class Question(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, from_attributes=True)
    grade: Literal["10", "11", "12"]
    topic: str = Field(min_length=1, max_length=200)
    level: Literal["Nhận biết", "Thông hiểu", "Vận dụng", "Vận dụng cao"]
    content: str = Field(min_length=1, max_length=15000)
    options: dict[Literal["A", "B", "C", "D", "a", "b", "c", "d"], Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=15000)]] | None = None
    answer: str = Field(max_length=15000)
    version: int = Field(ge=0, le=2147483646)


    @model_validator(mode="after")
    def valid_options(self):
        if self.options is None:
            return self
        labels = set(self.options)
        if labels == {"A", "B", "C", "D"}:
            if self.answer and self.answer not in self.options:
                raise ValueError("Đáp án đúng phải là A, B, C hoặc D.")
        elif labels == {"a", "b", "c", "d"}:
            if self.answer and (len(self.answer) != 4 or set(self.answer) - {"1", "0", "-"}):
                raise ValueError("Đáp án đúng/sai cần có giá trị cho bốn ý.")
        else:
            raise ValueError("Nhập đủ bốn phương án trắc nghiệm hoặc bốn ý đúng/sai.")
        return self

    @property
    def kind(self):
        if self.options is None:
            return "short_answer"
        return "true_false" if "a" in self.options else "multiple_choice"


class SavedQuestion(Question):
    id: str


class QuestionSelection(BaseModel):
    id: UUID
    version: int = Field(ge=1)


class CreateBankPaper(BaseModel):
    folder_version: int | None = Field(default=None, ge=0)
    model_config = ConfigDict(str_strip_whitespace=True)
    title: str = Field(min_length=1, max_length=255)
    client_key: UUID
    questions: list[QuestionSelection] = Field(min_length=1, max_length=100)
