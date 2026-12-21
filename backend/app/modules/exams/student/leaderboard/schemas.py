from pydantic import BaseModel


class Choice(BaseModel):
    id: int
    name: str


class RankingRow(BaseModel):
    rank: int
    score: float
    seconds: int
    is_self: bool


class Leaderboard(BaseModel):
    classes: list[Choice]
    exams: list[Choice]
    class_id: int | None
    exam_id: int | None
    total_rows: int
    rows: list[RankingRow]
