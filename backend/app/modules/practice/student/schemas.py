from datetime import datetime
from typing import Annotated, Any, Literal
from uuid import UUID

from pydantic import BaseModel, Field, StrictBool, StringConstraints, field_serializer, model_validator

from app.core.clock import to_center_iso
from app.modules.exams.student.room.schemas import PaperQuestion, StudentPaper
from app.modules.exams.teacher.papers.schemas import CreatePaperRequest
from app.modules.materials.schemas import FolderNode


class StandaloneQuestion(CreatePaperRequest):
    grade: int | None = Field(default=None, ge=10, le=12)
    chapter: str = Field(default="", max_length=100)
    topic: str = Field(default="", max_length=100)

    @model_validator(mode="after")
    def single_question(self):
        if len(self.sections) != 1 or len(self.sections[0].questions) != 1 or self.source_file_id is not None:
            raise ValueError("Chỉ nhập một câu hỏi lẻ.")
        if self.topic.strip() and not self.chapter.strip():
            raise ValueError("Cần nhập chương khi đã chọn dạng.")
        return self


QuestionKey = Annotated[str, StringConstraints(pattern=r"^[1-9]\d{0,2}\.[1-9]\d{0,2}$")]
EditField = Annotated[str, StringConstraints(pattern=r"^(stem|[A-F]|[a-d])$")]
EditText = Annotated[str, StringConstraints(max_length=5000)]


class PracticeTextEdits(BaseModel):
    """Chữ học sinh sửa ở màn xem trước, theo mã câu "<phần>.<câu>" của đề sẽ lưu. Không có đáp án."""
    model_config = {"extra": "forbid"}
    edits: dict[QuestionKey, Annotated[dict[EditField, EditText], Field(max_length=7)]] = Field(
        default_factory=dict, max_length=500)


class PracticePaper(BaseModel):
    category: str | None = Field(default=None, exclude_if=lambda value: value is None)
    grade: int | None = Field(default=None, exclude_if=lambda value: value is None)
    id: int
    title: str
    kind: Literal["pdf", "structured"]
    question_count: int
    duration_minutes: int | None
    status: Literal["unattempted", "in-progress", "attempted"]
    chapters: list[str] = Field(default_factory=list, exclude_if=lambda value: not value)


class PersonalPracticePaper(PracticePaper):
    owner: Literal["student"] = "student"


class PersonalLabels(BaseModel):
    """Nhãn đề cá nhân. Lát 3.4: em sửa lại sau khi lưu."""
    model_config = {"extra": "forbid", "str_strip_whitespace": True}
    grade: int | None = Field(default=None, ge=10, le=12, strict=True)
    category: str | None = Field(default=None, min_length=1, max_length=50)


class EditPersonalLabels(BaseModel):
    model_config = {"extra": "forbid"}
    previous: PersonalLabels | None
    labels: PersonalLabels | None


class EditAnswerKey(BaseModel):
    """Em sửa đáp án một câu của đề mình tự tải lên. previous là đáp án em đang thấy (None nếu câu chưa có)."""
    model_config = {"extra": "forbid"}
    previous: str | list[str] | dict[str, StrictBool] | None
    answer: str | dict[str, StrictBool]


class CollectionRequest(BaseModel):
    id: UUID
    title: str = Field(min_length=1, max_length=120)
    questions: list[tuple[int, str]] = Field(min_length=1)


class ReplaceCollection(BaseModel):
    """Lát 3.5: sửa đề ghép bằng cách lưu bản mới và gỡ bản cũ. Kết quả đã làm giữ nguyên."""
    replacement: CollectionRequest


class SavedCollection(CollectionRequest):
    grade: int
    status: Literal["unattempted", "in-progress", "attempted"]


class StudentPracticePapers(BaseModel):
    collections: list[SavedCollection] = Field(default_factory=list, exclude_if=lambda value: not value)
    grade: int | None
    papers: list[PracticePaper | PersonalPracticePaper]


class _CenterTime(BaseModel):
    @field_serializer("*", when_used="json")
    def serialize_times(self, value: Any) -> Any:
        return to_center_iso(value) if isinstance(value, datetime) else value


class PracticeHistoryItem(_CenterTime):
    random_id: int | None = Field(default=None, exclude_if=lambda value: value is None)
    attempt_id: int | None
    paper_id: int | None
    paper_title: str
    submitted_at: datetime
    available: bool
    days_ago: int
    seconds: int
    correct: int
    checked: int
    gradable: int
    practiced: int
    question_count: int


class PracticeQuestionResult(BaseModel):
    status: Literal["correct", "partial", "wrong", "blank"]
    # Chỉ câu đúng/sai: số ý đúng trên số ý.
    right: int | None = Field(default=None, exclude_if=lambda value: value is None)
    total: int | None = Field(default=None, exclude_if=lambda value: value is None)


class PracticeResult(BaseModel):
    correct_count: int
    question_count: int
    statement_right: int
    statement_total: int
    questions: dict[str, PracticeQuestionResult]
    correct_answers: dict[str, Any]


class PracticeAttemptState(_CenterTime):
    """Cùng tên trường với AttemptState/StartResponse của phòng thi để giao diện dùng lại."""

    attempt_id: int
    paper_id: int
    paper_title: str
    status: Literal["in_progress", "submitted", "auto_submitted", "cancelled"]
    duration_minutes: int
    question_count: int
    started_at: datetime
    deadline_at: datetime
    submitted_at: datetime | None
    # Em bấm nộp sau deadline_at, trong 30 giây ân hạn. Tự chốt khi hết giờ (auto_submitted) lấy mốc deadline_at nên
    # không tính là muộn.
    personal: bool = False
    late: bool = False
    server_now: datetime
    answers: dict[str, Any]
    answers_version: int
    paper: StudentPaper
    # Chỉ có sau khi nộp: kết quả từng câu và đáp án đúng.
    result: PracticeResult | None = None


class PracticeSaveRequest(BaseModel):
    # Kiểm hình dạng chi tiết ở exams/domain/answers.py.
    answers: dict[str, Any]
    version: int = Field(ge=0)


class PracticeSaveResponse(_CenterTime):
    answers_version: int
    deadline_at: datetime
    server_now: datetime


class PracticeSubmitRequest(BaseModel):
    """Không gửi answers thì chấm bản đã lưu. Gửi answers thì phải kèm version của bản lưu máy đang giữ."""

    answers: dict[str, Any] | None = None
    version: int | None = Field(default=None, ge=0)

    @model_validator(mode="after")
    def version_with_answers(self):
        if self.answers is not None and self.version is None:
            raise ValueError("Gửi bài làm thì phải kèm version.")
        return self


class QuestionSummary(BaseModel):
    owner: Literal["teacher", "student"] | None = None
    grade: int | None = None
    lesson: str = ""
    exercise_type: str = ""
    chapter: str = ""
    topic: str = ""
    checks: list[tuple[int, bool]] = Field(default_factory=list)
    singles: list[tuple[str, int, bool | None]] = Field(default_factory=list)


BankDifficulty = Literal["Nhận biết", "Thông hiểu", "Vận dụng", "Vận dụng cao"]


class BankQuestion(QuestionSummary):
    shared_classification: bool = False
    difficulty: BankDifficulty | None = None
    paper_id: int
    title: str
    grade: int
    owner: Literal["student", "teacher"]
    kind: Literal["structured", "pdf"]
    question: PaperQuestion
    status: Literal["correct", "incorrect", "pending", "unattempted"] = "unattempted"


class PracticeBank(BaseModel):
    nodes: list[FolderNode]
    questions: list[BankQuestion]


class RandomDraw(BaseModel):
    collection_id: UUID | None = None
    key: UUID
    replace_key: UUID | None = None
    questions: list[tuple[int, str]] = Field(min_length=1)
    topic: str = Field(default="", max_length=100)
    difficulty: BankDifficulty | None = None


class PendingRandom(BaseModel):
    collection_id: UUID | None = Field(default=None, exclude_if=lambda value: value is None)
    key: str
    title: str
    questions: list[tuple[int, str]]
    answered: int
    correct: int
    checked: int
    elapsed: int


class RandomProgress(BaseModel):
    key: UUID
    index: int = Field(ge=0)
    total: int = Field(gt=0)
    topic: str = Field(default="", max_length=100)
    difficulty: BankDifficulty | None = None
    elapsed: int = Field(default=0, ge=0, le=86400)


class RandomReview(BaseModel):
    item: BankQuestion | None
    result: dict[str, Any] | None


class QuestionAction(BaseModel):
    random_set: RandomProgress | None = None
    client_key: UUID
    action: Literal["answer", "remove", "tag", "key"]
    answer: str | dict[str, bool] | None = None
    chapter: str = Field(default="", max_length=100)
    topic: str = Field(default="", max_length=100)
