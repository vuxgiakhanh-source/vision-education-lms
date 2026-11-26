"""Truy vấn của giáo viên khi theo dõi và điều khiển phòng thi.

- Màn theo dõi: MỘT câu lấy mọi em, không cộng dồn từ nhật ký sự kiện.
- Thao tác lên lượt thi (gia hạn, mở lại, mở lượt mới) nằm ở đây; vòng đời lượt thi dùng chung
  (khóa dòng, chốt bài, ghi sự kiện) vẫn ở attempts/repository.py.
- Mọi câu kiểm quyền sở hữu lọc theo exams.created_by. Người tạo kỳ thi không đổi sau khi tạo,
  nên kiểm bằng câu đọc thường rồi mới khóa dòng lượt thi là đủ.

Quy ước: repository không commit. Service quyết định ranh giới giao dịch.
"""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import and_, func, select, text, update
from sqlalchemy.engine import Row
from sqlalchemy.orm import Session

from app.models.exam import Exam, ExamParticipant
from app.models.exam_attempt import ExamAttempt
from app.models.user import User


class MonitorRepository:
    def __init__(self, db: Session) -> None:
        self.db = db

    # ----- quyền sở hữu -----
    def get_owned_exam(self, exam_id: int, teacher_id: int) -> Exam | None:
        return self.db.scalars(
            select(Exam)
            .where(Exam.id == exam_id, Exam.created_by == teacher_id)
            .execution_options(populate_existing=True)
        ).first()

    def owns_attempt(self, attempt_id: int, teacher_id: int) -> bool:
        """Lượt thi thuộc một kỳ thi do giáo viên này tạo."""
        return self.db.scalar(
            select(ExamAttempt.id)
            .join(Exam, Exam.id == ExamAttempt.exam_id)
            .where(ExamAttempt.id == attempt_id, Exam.created_by == teacher_id)
        ) is not None

    # ----- theo dõi -----
    def list_participants_with_latest_attempt(self, exam_id: int) -> list[Row]:
        """Mọi người có tên trong kỳ thi kèm lượt hiện hành (attempt_no lớn nhất), kể cả em chưa vào.

        Không kéo cột đáp án (JSON) về: 500 em x vài KB mỗi lần cô làm mới là vô ích. Số câu đã trả lời lấy bằng
        JSON_LENGTH ngay trong MySQL.
        """
        latest = (
            select(
                ExamAttempt.exam_id.label("exam_id"),
                ExamAttempt.student_id.label("student_id"),
                func.max(ExamAttempt.attempt_no).label("attempt_no"),
            )
            .where(ExamAttempt.exam_id == exam_id)
            .group_by(ExamAttempt.exam_id, ExamAttempt.student_id)
            .subquery()
        )
        stmt = (
            select(
                ExamParticipant.student_id,
                User.full_name,
                ExamAttempt.id.label("attempt_id"),
                ExamAttempt.attempt_no,
                ExamAttempt.status,
                ExamAttempt.started_at,
                ExamAttempt.deadline_at,
                ExamAttempt.last_seen_at,
                ExamAttempt.submitted_at,
                ExamAttempt.current_item,
                ExamAttempt.score,
                ExamAttempt.max_score,
                ExamAttempt.away_count,
                ExamAttempt.away_ms,
                ExamAttempt.fullscreen_exit_count,
                ExamAttempt.offline_count,
                ExamAttempt.grant_reason,
                func.json_length(ExamAttempt.answers).label("answered"),
            )
            .select_from(ExamParticipant)
            .join(User, User.id == ExamParticipant.student_id)
            .outerjoin(
                latest,
                and_(latest.c.exam_id == ExamParticipant.exam_id, latest.c.student_id == ExamParticipant.student_id),
            )
            .outerjoin(
                ExamAttempt,
                and_(
                    ExamAttempt.exam_id == latest.c.exam_id,
                    ExamAttempt.student_id == latest.c.student_id,
                    ExamAttempt.attempt_no == latest.c.attempt_no,
                ),
            )
            .where(ExamParticipant.exam_id == exam_id)
            .order_by(User.full_name, ExamParticipant.student_id)
        )
        return list(self.db.execute(stmt).all())

    def is_participant(self, exam_id: int, student_id: int) -> bool:
        return self.db.scalar(
            select(ExamParticipant.student_id).where(
                ExamParticipant.exam_id == exam_id, ExamParticipant.student_id == student_id
            )
        ) is not None

    # ----- gia hạn -----
    def extend_attempt_deadline(self, attempt_id: int, new_deadline: datetime) -> int:
        """Chỉ gia hạn lượt đang làm và chỉ kéo dài ra (không rút ngắn)."""
        result = self.db.execute(
            update(ExamAttempt)
            .where(ExamAttempt.id == attempt_id, ExamAttempt.status == "in_progress", ExamAttempt.deadline_at < new_deadline)
            .values(deadline_at=new_deadline)
            .execution_options(synchronize_session=False)
        )
        return result.rowcount

    def lock_in_progress_attempt_ids(self, exam_id: int) -> list[int]:
        """Khóa mọi lượt đang làm của kỳ thi trước khi gia hạn cả phòng."""
        return list(
            self.db.scalars(
                select(ExamAttempt.id)
                .where(ExamAttempt.exam_id == exam_id, ExamAttempt.status == "in_progress")
                .with_for_update()
            )
        )

    def extend_all_in_progress(self, exam_id: int, minutes: int) -> int:
        """Gia hạn mọi lượt đang làm của kỳ thi bằng một câu lệnh."""
        result = self.db.execute(
            update(ExamAttempt)
            .where(ExamAttempt.exam_id == exam_id, ExamAttempt.status == "in_progress")
            .values(deadline_at=func.date_add(ExamAttempt.deadline_at, text(f"INTERVAL {int(minutes)} MINUTE")))
            .execution_options(synchronize_session=False)
        )
        return result.rowcount

    def extend_exam_close(self, exam_id: int, teacher_id: int, minutes: int) -> int:
        """Dời giờ đóng phòng để em vào muộn sau này cũng được tính theo giờ mới. Chỉ kỳ thi của chính giáo viên."""
        result = self.db.execute(
            update(Exam)
            .where(Exam.id == exam_id, Exam.created_by == teacher_id)
            .values(
                closes_at=func.date_add(Exam.closes_at, text(f"INTERVAL {int(minutes)} MINUTE")),
                version=Exam.version + 1,
            )
            .execution_options(synchronize_session=False)
        )
        return result.rowcount

    # ----- mở lại, mở lượt mới -----
    def reopen_attempt(self, attempt_id: int, new_deadline: datetime) -> int:
        """Mở lại lượt đã bị hệ thống tự chốt để em làm tiếp, giữ nguyên đáp án đã lưu.

        Tăng write_epoch để mọi thiết bị đã mất quyền phải đồng bộ lại. Xóa biên nhận cũ vì bài chưa còn là bản nộp.
        """
        result = self.db.execute(
            update(ExamAttempt)
            .where(ExamAttempt.id == attempt_id, ExamAttempt.status == "auto_submitted")
            .values(
                status="in_progress", deadline_at=new_deadline, write_epoch=ExamAttempt.write_epoch + 1,
                receipt_code=None, submitted_at=None, content_digest=None, submit_request_id=None,
                score=None, max_score=None,
            )
            .execution_options(synchronize_session=False)
        )
        return result.rowcount

    def lock_student_attempts(self, exam_id: int, student_id: int) -> list[ExamAttempt]:
        """Khóa mọi lượt của em trong kỳ thi để hai lần bấm "mở lượt mới" không cùng tính ra một số lượt."""
        return list(
            self.db.scalars(
                select(ExamAttempt)
                .where(ExamAttempt.exam_id == exam_id, ExamAttempt.student_id == student_id)
                .order_by(ExamAttempt.attempt_no)
                .with_for_update()
                .execution_options(populate_existing=True)
            )
        )

    def insert_extra_attempt(
        self, *, exam_id: int, student_id: int, attempt_no: int, now: datetime, deadline_at: datetime,
        granted_by: int, reason: str, shuffle_seed: int,
    ) -> int:
        attempt = ExamAttempt(
            exam_id=exam_id, student_id=student_id, attempt_no=attempt_no, started_at=now, deadline_at=deadline_at,
            status="in_progress", answers={}, answers_version=0, write_epoch=1, shuffle_seed=shuffle_seed,
            granted_by=granted_by, grant_reason=reason[:200], last_seen_at=None,
        )
        self.db.add(attempt)
        self.db.flush()
        return attempt.id
