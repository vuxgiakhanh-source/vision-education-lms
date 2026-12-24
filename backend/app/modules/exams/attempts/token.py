"""Token riêng cho một lượt thi.

Vì sao không dùng token đăng nhập: token đăng nhập hết hạn theo giờ đăng nhập (180 phút), còn ca thi có hạn riêng.
Token lượt thi gắn với MỘT lượt và hết hạn ở deadline_at + khoảng đệm, nên em F5, mạng lag hay mở lại tab giữa
giờ vẫn vào lại được mà không phải đăng nhập, và token không dùng được cho việc nào khác.

- Phạm vi "exam_attempt": token đăng nhập không dùng được ở đây, và ngược lại (decode_access_token từ chối
  token có `scope`).
- Hạn: deadline_at + TOKEN_BUFFER. Đủ dài để nộp bài và xem biên nhận sau hạn, nhưng không mãi mãi.
- sendBeacon không đặt được header Authorization nên API sự kiện nhận token trong thân yêu cầu; hàm xác thực
  dùng chung cho cả hai đường.
- Token chỉ chứng minh "em này đang dự lượt này". Quyền ghi vẫn do write_epoch quyết định.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from jose import JWTError

from app.core.clock import CENTER_TZ
from app.core.security import create_scoped_token, decode_scoped_token
from app.modules.exams.domain.exceptions import NotAllowedToEnter

SCOPE = "exam_attempt"
TOKEN_BUFFER = timedelta(minutes=60)


@dataclass(frozen=True)
class AttemptClaims:
    attempt_id: int
    student_id: int
    expires_at: datetime | None = None


def token_expiry(deadline_at: datetime) -> datetime:
    """deadline_at là giờ Việt Nam không múi giờ trong DB; JWT cần thời điểm tuyệt đối có múi giờ."""
    return deadline_at.replace(tzinfo=CENTER_TZ).astimezone(timezone.utc) + TOKEN_BUFFER


def issue_attempt_token(*, attempt_id: int, student_id: int, deadline_at: datetime) -> str:
    return create_scoped_token(
        {"sub": str(student_id), "aid": attempt_id}, SCOPE, token_expiry(deadline_at)
    )


def verify_attempt_token(token: str) -> AttemptClaims:
    """Trả (lượt, học sinh) từ token. Mọi lỗi (hỏng, hết hạn, sai phạm vi) đều là NotAllowedToEnter."""
    try:
        payload = decode_scoped_token(token, SCOPE)
        return AttemptClaims(
            attempt_id=int(payload["aid"]),
            student_id=int(payload["sub"]),
            expires_at=datetime.fromtimestamp(int(payload["exp"]), tz=timezone.utc),
        )
    except (JWTError, KeyError, ValueError, TypeError) as exc:
        raise NotAllowedToEnter("Phiên làm bài không hợp lệ hoặc đã hết hạn.") from exc


def renewed_token(claims: AttemptClaims, deadline_at: datetime) -> str | None:
    """Token mới khi hạn nộp đã bị kéo dài quá hạn của token đang dùng (giáo viên gia hạn hoặc mở lại lượt).

    Router gọi sau mỗi lần lưu thành công và trả token mới cho trình duyệt. Trả None nếu token cũ còn đủ dài.
    Token đã hết hạn thì không xác thực được để đổi, nên phải đổi sớm, trong lúc em còn đang làm bài.
    """
    # `exp` trong JWT làm tròn xuống giây nên cho sai số 1 giây, nếu không lần lưu nào cũng cấp token mới.
    if claims.expires_at is not None and token_expiry(deadline_at) <= claims.expires_at + timedelta(seconds=1):
        return None
    return issue_attempt_token(attempt_id=claims.attempt_id, student_id=claims.student_id, deadline_at=deadline_at)
