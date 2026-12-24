"""ExamDomainRoute: mỗi lỗi miền phòng thi ra đúng mã HTTP và đúng dạng detail {"code", "message", ...}."""

import pytest
from fastapi import APIRouter, FastAPI
from fastapi.testclient import TestClient

from app.modules.exams.domain.exceptions import (
    AnswerKeyIncomplete,
    AttemptClosed,
    EpochMismatch,
    ExamDomainError,
    ExamNotFound,
    InvalidAnswers,
    InvalidTeacherAction,
    NotAllowedToEnter,
    RequestIdReused,
    VersionConflict,
)
from app.modules.exams.http_errors import ExamDomainRoute

CASES = {
    "not_found": (ExamNotFound("Không thấy kỳ thi."), 404, {"code": "exam_not_found", "message": "Không thấy kỳ thi."}),
    "not_allowed": (NotAllowedToEnter(), 403, {"code": "not_allowed_to_enter", "message": "not_allowed_to_enter"}),
    "closed": (
        AttemptClosed("Đã nộp.", receipt_code="R-1"),
        410,
        {"code": "attempt_closed", "message": "Đã nộp.", "receipt_code": "R-1"},
    ),
    "closed_no_receipt": (AttemptClosed(), 410, {"code": "attempt_closed", "message": "attempt_closed", "receipt_code": None}),
    "epoch": (EpochMismatch("x"), 409, {"code": "epoch_mismatch", "message": "x"}),
    "version": (
        VersionConflict({"1": "A"}, 3),
        409,
        {
            "code": "version_conflict",
            "message": "Bản lưu trên máy chủ đã khác.",
            "server_answers": {"1": "A"},
            "server_version": 3,
        },
    ),
    "reused": (RequestIdReused("y"), 409, {"code": "request_id_reused", "message": "y"}),
    "teacher": (InvalidTeacherAction("z"), 409, {"code": "invalid_teacher_action", "message": "z"}),
    "answers": (InvalidAnswers("bad"), 422, {"code": "invalid_answers", "message": "bad"}),
    "key": (
        AnswerKeyIncomplete(["1", "2a"]),
        422,
        {"code": "answer_key_incomplete", "message": "Thiếu đáp án: 1, 2a", "missing": ["1", "2a"]},
    ),
    "base": (ExamDomainError(), 409, {"code": "exam_error", "message": "exam_error"}),
}


class _UnlistedDomainError(ExamDomainError):
    code = "unlisted"


CASES["unlisted"] = (_UnlistedDomainError("u"), 409, {"code": "unlisted", "message": "u"})


@pytest.fixture(scope="module")
def client():
    router = APIRouter(route_class=ExamDomainRoute)

    @router.get("/raise/{name}")
    def raise_error(name: str):
        raise CASES[name][0]

    @router.get("/value")
    def value_error():
        raise ValueError("không phải lỗi miền")

    app = FastAPI()
    app.include_router(router)
    return TestClient(app, raise_server_exceptions=True)


@pytest.mark.parametrize("name", list(CASES))
def test_domain_error_maps_to_status_and_detail(client, name):
    _, status_code, detail = CASES[name]
    response = client.get(f"/raise/{name}")
    assert response.status_code == status_code
    assert response.json() == {"detail": detail}


def test_non_domain_error_is_not_mapped(client):
    with pytest.raises(ValueError):
        client.get("/value")
