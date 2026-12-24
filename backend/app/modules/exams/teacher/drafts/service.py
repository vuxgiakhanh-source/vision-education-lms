from datetime import datetime

from pydantic import ValidationError
from sqlalchemy.exc import IntegrityError

from app.core import clock
from app.models.exam import Exam
from app.modules.exams.domain.answer_key import missing_questions
from app.modules.exams.domain.deadline import duration_fits
from app.modules.exams.source_files.exceptions import (
    OfficeConverterError,
    SourceFileNotFoundError,
    SourceFileReadError,
    SourceFileUnavailableError,
)
from app.modules.exams.teacher.exam_bank.service import DEFAULT_CATEGORIES
from app.modules.exams.teacher.imports.schemas import DocxReviewResponse
from app.modules.exams.teacher.imports.service import ExamImportService
from app.modules.exams.teacher.papers.repository import PaperRepository
from app.modules.notifications.student import exam_notice
from app.modules.schedule.student.repository import ScheduleRepository

from .exceptions import (
    DraftConflictError,
    DraftGoneError,
    DraftNotFoundError,
    DraftSourceUnavailableError,
    ExamNotReadyError,
    InvalidDraftAudienceError,
    InvalidDraftFieldsError,
    PaperUnavailableError,
)
from .repository import ExamDraftRepository
from .schemas import (
    CreateExamDraftRequest,
    ExamAudienceClass,
    ExamAudienceOptions,
    ExamAudienceStudent,
    ExamDraftAudience,
    ExamDraftFields,
    ExamDraftResponse,
    PublishExamRequest,
    PublishExamResponse,
    UpdateExamDraftRequest,
)


class ExamDraftService:
    def __init__(
        self, repository: ExamDraftRepository, papers: PaperRepository, imports: ExamImportService | None = None,
    ) -> None:
        self.repository = repository
        self.papers = papers
        self.imports = imports

    def _check_kind(self, kind):
        if self.repository.assistant is not None and kind == "homework":
            raise InvalidDraftFieldsError("Chỉ giáo viên được giao bài tập chung toàn khối.")

    def create_draft(self, teacher_id: int, request: CreateExamDraftRequest) -> int:
        self._check_kind(request.kind)
        key = str(request.autosave_key) if request.autosave_key is not None else None
        try:
            with self.repository.transaction():
                if key is not None:
                    existing = self.repository.get_by_autosave_key(teacher_id, key)
                    if existing is not None:
                        return self._active_autosave_id(existing)
                self._require_owned_source(teacher_id, request.source_file_id)
                self._require_usable_paper(teacher_id, request.paper_id)
                self._validate_audience(request.audience)
                exam = Exam(
                    **request.model_dump(exclude={"autosave_key"}),
                    created_by=teacher_id,
                    status="draft",
                    created_at=clock.center_local_now(),
                    autosave_key=key,
                )
                return self.repository.add(exam)
        except IntegrityError:
            # Hai lần gửi cùng khóa có thể cùng thấy chưa có bản nháp trước INSERT.
            if key is not None:
                existing = self.repository.get_by_autosave_key(teacher_id, key)
                if existing is not None:
                    return self._active_autosave_id(existing)
            raise

    def list_drafts(self, teacher_id: int) -> list[ExamDraftResponse]:
        return [ExamDraftResponse.model_validate(exam) for exam in self.repository.list_drafts(teacher_id)]

    def get_audience_options(self) -> ExamAudienceOptions:
        return ExamAudienceOptions(
            classes=[ExamAudienceClass.model_validate(row._mapping) for row in self.repository.audience_classes(clock.center_local_now())],
            students=[ExamAudienceStudent.model_validate(row._mapping) for row in self.repository.audience_students()],
        )

    def get_draft(self, teacher_id: int, exam_id: int) -> ExamDraftResponse:
        return ExamDraftResponse.model_validate(self._get_draft(teacher_id, exam_id))

    def get_draft_by_autosave_key(self, teacher_id: int, key: str) -> ExamDraftResponse:
        exam = self.repository.get_by_autosave_key(teacher_id, key)
        if exam is None:
            raise DraftNotFoundError("Không tìm thấy kỳ thi nháp.")
        self._active_autosave_id(exam)
        return ExamDraftResponse.model_validate(exam)

    def update_draft(self, teacher_id: int, exam_id: int, request: UpdateExamDraftRequest) -> ExamDraftResponse:
        with self.repository.transaction():
            exam = self._get_draft(teacher_id, exam_id, for_update=True)
            if exam.version != request.version:
                raise DraftConflictError("Bản nháp đã được cập nhật ở nơi khác.")
            changes = request.model_dump(exclude={"version"}, exclude_unset=True)
            selected_paper = changes.get("paper_id", exam.paper_id)
            if "source_file_id" in changes and request.source_file_id != exam.source_file_id:
                self._require_owned_source(teacher_id, request.source_file_id)
                if exam.paper_id is not None and selected_paper == exam.paper_id:
                    attached_paper = self.papers.get_owned(exam.paper_id, teacher_id)
                    if request.source_file_id is not None and (
                        attached_paper is None or attached_paper.source_file_id != request.source_file_id
                    ):
                        changes["paper_id"] = None
                    elif request.source_file_id is None and "paper_id" not in changes:
                        changes["paper_id"] = None
            if "paper_id" in changes:
                self._require_usable_paper(teacher_id, changes["paper_id"])
            self._check_kind(changes.get("kind", exam.kind))
            if self.repository.assistant is not None:
                audience = changes.get("audience", exam.audience)
                self._validate_audience(ExamDraftAudience.model_validate(audience) if audience else None)
            elif "audience" in changes and changes["audience"] != exam.audience:
                self._validate_audience(request.audience)
            try:
                ExamDraftFields.model_validate({
                    name: changes.get(name, getattr(exam, name)) for name in ExamDraftFields.model_fields
                })
            except ValidationError as error:
                raise InvalidDraftFieldsError(error.errors()[0]["msg"]) from error
            for field, value in changes.items():
                setattr(exam, field, value)
            exam.version += 1
            return ExamDraftResponse.model_validate(exam)

    def delete_draft(self, teacher_id: int, exam_id: int) -> None:
        with self.repository.transaction():
            exam = self._get_draft(teacher_id, exam_id, for_update=True)
            # Giữ lại khóa tự lưu để POST bị gửi lại không dựng lại bản đã xóa.
            exam.discarded_at = clock.center_local_now()
            exam.paper_id = exam.title = exam.description = None
            exam.source_file_id = None
            exam.opens_at = exam.closes_at = exam.duration_minutes = None
            exam.schedule_inputs = None
            exam.audience = None

    def publish(self, teacher_id: int, exam_id: int, request: PublishExamRequest) -> PublishExamResponse:
        """Phát hành kỳ thi trong MỘT giao dịch.

        Điều kiện luôn đúng sau khi phát hành:
        - Kỳ thi đủ tên, đề, giờ mở/đóng và thời lượng; đề thuộc giáo viên và đủ đáp án mọi câu.
        - Đề gắn với đúng tệp đang được chọn và bị khóa cấu trúc (status = locked).
        - Danh sách người thi được chốt vào exam_participants theo thành viên lớp TẠI LÚC PHÁT HÀNH;
          học sinh vào lớp sau đó không tự có tên.
        - Bấm phát hành lặp (hai tab, gửi lại) chỉ tạo một danh sách: lần sau trả lại kết quả đã có.
        """
        # Dựng PDF theo lựa chọn đã lưu trong nháp. Giao dịch phát hành sẽ kiểm lại phiên bản trước khi chốt.
        page_view = self._prepare_page_view(teacher_id, exam_id, request.version)
        now = clock.center_local_now()
        with self.repository.transaction():
            exam = self.repository.get_owned_exam(teacher_id, exam_id, for_update=True)
            if exam is None or exam.discarded_at is not None:
                raise DraftNotFoundError("Không tìm thấy kỳ thi.")
            if self.repository.assistant is not None:
                self._check_kind(exam.kind)
                self._validate_audience(ExamDraftAudience.model_validate(exam.audience or {}))
                now = clock.center_local_now()
            if exam.status == "published":
                return PublishExamResponse(
                    exam_id=exam.id, participants=self.repository.count_participants(exam.id), skipped_student_ids=[]
                )
            if exam.status != "draft":
                raise DraftGoneError("Kỳ thi đã bị hủy.")
            if exam.version != request.version:
                raise DraftConflictError("Kỳ thi đã được cập nhật ở nơi khác. Hãy tải lại trước khi phát hành.")

            problems: list[str] = []
            if not exam.title:
                problems.append("chưa có tên kỳ thi")
            deadlines = {}
            fixed = exam.kind == "homework" and exam.homework_mode == "fixed"
            if exam.kind != "practice":
                exam.practice_grade = exam.practice_tags = None
            if exam.kind != "homework":
                exam.homework_week = exam.homework_mode = None
            exam.schedule_inputs = None
            if exam.kind == "practice":
                if not exam.practice_grade or not exam.practice_tags:
                    problems.append("hãy chọn khối và ít nhất một thẻ cho đề luyện tập")
                # Published rows require a complete window. This storage bound is never a student deadline.
                exam.opens_at, exam.closes_at = now.replace(microsecond=0), datetime(9999, 12, 30)
                exam.early_entry = False
            elif exam.kind == "homework":
                self.repository.lock_homework_students((exam.audience or {}).get("class_ids") or [])
                now = clock.center_local_now()
                if not exam.homework_week:
                    problems.append("chưa chọn buổi học của bài tập")
                if fixed:
                    if not exam.closes_at or exam.closes_at <= now:
                        raise ExamNotReadyError(["hãy đặt hạn nộp chung sau thời điểm giao bài"], [])
                else:
                    exam.homework_mode = "next_lesson"
                    exam.closes_at = None
                exam.opens_at = now.replace(microsecond=0)
                exam.early_entry = False
            elif exam.opens_at is None or exam.closes_at is None:
                problems.append("chưa đủ giờ mở và giờ đóng phòng")
            elif exam.closes_at <= now:
                problems.append("giờ đóng phòng đã qua")
            if not exam.duration_minutes:
                problems.append("chưa có thời lượng làm bài")
            elif exam.kind == "exam" and exam.opens_at and exam.closes_at and not duration_fits(exam.opens_at, exam.closes_at, exam.duration_minutes):
                problems.append("thời lượng làm bài dài hơn khung mở phòng")

            missing: list[str] = []
            paper = None
            if exam.paper_id is None:
                problems.append("chưa chọn đề")
            else:
                # Category edits lock the catalog before papers. Keep that order here too.
                catalog = self.papers.lock_categories() if exam.save_to_bank and request.bank_category else None
                paper = self.papers.get_owned(exam.paper_id, teacher_id, for_update=True)
                if paper is None:
                    problems.append("đề đã chọn không còn dùng được")
                elif exam.source_file_id is not None and paper.source_file_id != exam.source_file_id:
                    problems.append("chưa duyệt xong tệp đề đang chọn")
                else:
                    if exam.save_to_bank and paper.visibility == "private":
                        if not request.bank_grade or not request.bank_category:
                            problems.append("hãy chọn Khối và Loại đề để lưu đề mới vào Kho")
                        elif request.bank_category not in (catalog.names if catalog else DEFAULT_CATEGORIES):
                            problems.append("loại đề đã thay đổi, hãy chọn lại")
                    if exam.kind == "practice" and self.repository.blocked_practice_source(paper.id, now):
                        problems.append("đề đang dùng cho bài thi hoặc bài tập chưa hoàn tất, hãy chọn đề khác")
                    key = self.papers.get_answer_key(paper.id, for_update=True)
                    questions = [q for s in (paper.structure or {}).get("sections", []) for q in s.get("questions", [])]
                    if not questions:
                        problems.append("đề chưa có câu nào")
                    missing = missing_questions(questions, key.key if key else {})
                    if missing:
                        problems.append(f"đề còn {len(missing)} câu chưa có đáp án")

            if exam.kind == "homework":
                chosen = exam.audience or {}
                ids = chosen.get("class_ids") or []
                classes = self.repository.audience_classes(now)
                grades = {row.grade for row in classes if row.id in ids}
                if len(grades) != 1 or chosen.get("student_ids"):
                    raise ExamNotReadyError(["hãy chọn một khối để giao bài tập"], missing)
                grade = grades.pop()
                exam.audience = {"class_ids": [row.id for row in classes if row.grade == grade], "student_ids": []}
            participants, skipped = self._resolve_participants(exam.audience or {}, now)
            if self.repository.assistant is not None and skipped:
                raise InvalidDraftAudienceError("Danh sách học sinh đã thay đổi. Hãy chọn lại.")
            if exam.kind == "practice" and participants and paper is not None:
                overlap = self.repository.practice_overlap(paper.id, [uid for uid, _, _ in participants])
                if overlap is not None:
                    problems.append(f"HS{overlap} đã được giao đề luyện tập này. Hãy bỏ người nhận trùng hoặc thu hồi lần giao cũ")
            if exam.kind == "homework" and participants and not fixed:
                schedule = ScheduleRepository(self.repository.db)
                students = [uid for uid, _, _ in participants]
                deadlines = schedule.homework_deadlines(students, grade, now)
                missing_schedule = [f"HS{uid}" for uid in students if uid not in deadlines]
                if missing_schedule:
                    problems.append("chưa có buổi học tiếp theo cho " + ", ".join(missing_schedule))
                else:
                    exam.closes_at = max(due for _, due in deadlines.values())
            if not participants:
                problems.append("chưa có học sinh dự thi (lớp trống hoặc chưa chọn ai)")
            if problems:
                raise ExamNotReadyError(problems, missing)

            if exam.kind != "practice":
                self.papers.freeze_key(exam.id, key)
            self.repository.add_participants(exam.id, participants, deadlines)
            if paper.status != "locked":
                paper.status = "locked"
                paper.locked_at = now
            # Đề chọn từ Kho đã là 'bank'; chỉ đề mới tải cho kỳ thi này mới đổi.
            if exam.save_to_bank and paper.visibility == "private":
                paper.bank_labels = {"grade": request.bank_grade, "category": request.bank_category}
                paper.visibility = "bank"
            exam.status = "published"
            exam.page_view = page_view
            exam.source_file_id = None
            exam.version += 1
            title = {"exam": "Kỳ thi mới", "homework": "Bài tập mới", "practice": "Bài luyện tập mới"}[exam.kind]
            detail = {"exam": f" · Mở lúc {exam.opens_at:%H:%M ngày %d/%m}.",
                      "homework": " · Nộp trước buổi học tiếp theo của em.",
                      "practice": " · Mở trong Tự luyện, không có hạn nộp."}[exam.kind]
            if exam.kind == "homework":
                title += f" · Buổi {exam.homework_week}"
                if fixed:
                    detail = f" · Nộp trước {exam.closes_at:%H:%M ngày %d/%m/%Y}."
            exam_notice(self.repository.db, exam, title, ids=[uid for uid, _, _ in participants],
                        key="assigned", detail=detail)
            return PublishExamResponse(exam_id=exam.id, participants=len(participants), skipped_student_ids=skipped)

    def _prepare_page_view(self, teacher_id: int, exam_id: int, version: int) -> bool:
        """Kiểm tệp ngoài giao dịch. Khi ghi sẽ khóa và kiểm lại phiên bản nháp."""
        with self.repository.transaction():
            exam = self.repository.get_owned_exam(teacher_id, exam_id)
            if exam is None or exam.discarded_at is not None:
                raise DraftNotFoundError("Không tìm thấy kỳ thi.")
            if exam.status != "draft":
                # Đã phát hành (gửi lại) hoặc đã hủy: giao dịch phát hành tự trả kết quả hoặc báo lỗi.
                return False
            if exam.version != version:
                raise DraftConflictError("Kỳ thi đã được cập nhật ở nơi khác. Hãy tải lại trước khi phát hành.")
            paper = self.papers.get_owned(exam.paper_id, teacher_id) if exam.paper_id else None
            word_view = exam.kind != "practice" and exam.page_view
            if word_view:
                source_id, layout = self._word_layout(exam, paper)
            elif paper and paper.kind == "pdf":
                pdf_id = paper.source_file_id
                last_page = max((q.get("page") or 1 for section in paper.structure["sections"]
                                 for q in section["questions"]), default=1)
            else:
                return False
        if word_view:
            return self._check_word(teacher_id, source_id, layout)
        if not pdf_id or not self.imports:
            raise ExamNotReadyError(["thiếu tệp PDF của đề"])
        try:
            pages = self.imports.pdf_page_count(teacher_id, pdf_id)
        except (SourceFileNotFoundError, SourceFileReadError) as error:
            raise ExamNotReadyError([str(error)]) from error
        if last_page > pages:
            raise ExamNotReadyError([f"câu hỏi trỏ tới trang {last_page} nhưng PDF chỉ có {pages} trang"])
        return False

    def _word_layout(self, exam, paper):
        source_id = exam.source_file_id
        if (
            not self.imports or exam.shuffle_questions is not False or not source_id or not paper
            or paper.kind != "structured" or paper.source_file_id != source_id
        ):
            raise ExamNotReadyError(["chỉ có thể xem cả trang với đề Word đã duyệt và tắt đảo câu"])
        question_layout = [
            [(question["number"], question["type"]) for question in section["questions"]]
            for section in paper.structure["sections"]
        ]
        if any(
            (question.get("content") or {}).get("edits")
            for section in paper.structure["sections"] for question in section["questions"]
        ):
            raise ExamNotReadyError(["tệp Word và nội dung câu đã chỉnh khác nhau, hãy cập nhật tệp gốc trước"])
        return source_id, question_layout

    def _check_word(self, teacher_id, source_id, question_layout):
        try:
            review = DocxReviewResponse.model_validate(self.imports.read_review(teacher_id, source_id, "docx"))
            sections = [section for section in review.sections if section.questions]
            if len({section.exam for section in sections}) != 1:
                raise ExamNotReadyError(["mỗi tệp Word để xem cả trang phải chứa đúng một đề"])
            if any(
                question.has_solution or question.answer.status != "missing"
                for section in sections for question in section.questions
            ):
                raise ExamNotReadyError(["tệp Word có dấu đáp án hoặc lời giải, hãy tải bản đề sạch"])
            if question_layout != [[(q.number, q.kind) for q in section.questions] for section in sections]:
                raise ExamNotReadyError(["câu hỏi trên tệp Word và phiếu trả lời phải trùng loại và thứ tự"])
            self.imports.read_docx_preview(teacher_id, source_id)
        except (OfficeConverterError, SourceFileNotFoundError, SourceFileReadError, SourceFileUnavailableError, ValidationError) as error:
            raise ExamNotReadyError(["chưa chuẩn bị được PDF của đề Word, hãy kiểm tra tệp rồi thử lại"]) from error
        return True

    def _resolve_participants(self, audience: dict, now) -> tuple[list[tuple[int, str, int | None]], list[int]]:
        chosen_students = sorted(set(audience.get("student_ids") or []))
        class_ids = sorted(set(audience.get("class_ids") or []))
        usable = {row.id for row in self.repository.audience_students(chosen_students)} if chosen_students else set()
        rows: dict[int, tuple[int, str, int | None]] = {}
        if class_ids:
            for student_id, class_id in self.repository.class_members_at(class_ids, now):
                rows.setdefault(student_id, (student_id, "class", class_id))
        # Học sinh cô chọn riêng ghi là 'student' kể cả khi cũng có trong lớp đã chọn: lựa chọn riêng của cô rõ hơn.
        for student_id in usable:
            rows[student_id] = (student_id, "student", None)
        skipped = [s for s in chosen_students if s not in usable]
        return [rows[k] for k in sorted(rows)], skipped

    def _validate_audience(self, audience: ExamDraftAudience | None) -> None:
        if audience is None:
            return
        if audience.class_ids and len(self.repository.audience_classes(clock.center_local_now(), audience.class_ids)) != len(audience.class_ids):
            raise InvalidDraftAudienceError("Có lớp học không còn hợp lệ. Hãy kiểm tra lại danh sách lớp.")
        if audience.student_ids and len(self.repository.audience_students(audience.student_ids)) != len(audience.student_ids):
            raise InvalidDraftAudienceError("Có học sinh không còn hợp lệ. Hãy kiểm tra lại danh sách học sinh.")

    def _get_draft(self, teacher_id: int, exam_id: int, *, for_update: bool = False) -> Exam:
        exam = self.repository.get_draft(teacher_id, exam_id, for_update=for_update)
        if exam is None:
            raise DraftNotFoundError("Không tìm thấy kỳ thi nháp.")
        if exam.discarded_at is not None:
            raise DraftGoneError("Bản nháp đã được xóa.")
        return exam

    def _require_usable_paper(self, teacher_id: int, paper_id: int | None) -> None:
        if paper_id is not None and self.papers.lock_usable_paper_id(paper_id, teacher_id) is None:
            raise PaperUnavailableError("Đề đã chọn không còn dùng được. Hãy chọn lại đề.")

    def _require_owned_source(self, teacher_id: int, source_file_id: int | None) -> None:
        if source_file_id is not None and self.repository.lock_owned_source(source_file_id, teacher_id) is None:
            raise DraftSourceUnavailableError("Tệp đề đã tải không còn dùng được. Hãy chọn tệp khác hoặc bỏ tệp.")

    @staticmethod
    def _active_autosave_id(exam: Exam) -> int:
        if exam.discarded_at is not None or exam.status != "draft":
            raise DraftGoneError("Bản nháp này đã được xử lý.")
        return exam.id
