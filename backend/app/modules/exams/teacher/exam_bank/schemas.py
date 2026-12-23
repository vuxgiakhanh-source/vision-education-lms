from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints


class CategoryList(BaseModel):
    version: int
    names: list[str]


class CategoryEdit(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    version: int = Field(ge=0)
    previous: str | None = Field(default=None, min_length=1, max_length=50)
    name: str | None = Field(default=None, min_length=1, max_length=50)


class BankLabels(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    grade: Literal[10, 11, 12]
    areas: set[Literal["Đại số", "Hình học"]] = Field(default_factory=set)
    category: str = Field(min_length=1, max_length=50)


class EditLabels(BaseModel):
    previous: BankLabels | None
    labels: BankLabels | None


PaperTitle = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=255)]


class RenamePaper(BaseModel):
    model_config = ConfigDict(extra="forbid")
    previous: str = Field(max_length=255)
    title: PaperTitle


class HidePaper(BaseModel):
    model_config = ConfigDict(extra="forbid")
    hidden: bool = Field(strict=True)


class ExamPaperChoice(BaseModel):
    paper_id: int
    title: str
    labels: BankLabels | None = None


class BankPaper(ExamPaperChoice):
    uses: list[Literal["exam", "homework", "practice"]]
    source_kind: str | None
    draft: bool
    practiced: bool
    created_at: str
    question_count: int
