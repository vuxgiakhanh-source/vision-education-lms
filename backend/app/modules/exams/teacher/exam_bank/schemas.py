from pydantic import BaseModel


class ExamPaperChoice(BaseModel):
    paper_id: int
    title: str
