import unicodedata

from app.core.clock import to_center_iso

from .exceptions import BankLabelConflict, BankPaperMissing
from .repository import ExamBankRepository
from .schemas import BankLabels, BankPaper, CategoryEdit, CategoryList, EditLabels, ExamPaperChoice, HidePaper, RenamePaper

DEFAULT_CATEGORIES = ["Luyện chuyên đề","Kiểm tra thường xuyên","Giữa kỳ I","Cuối kỳ I","Giữa kỳ II","Cuối kỳ II","Thi thử tốt nghiệp THPT","Tổng ôn","Khác"]


class ExamBankService:
    def __init__(self, repository: ExamBankRepository) -> None:
        self.repository = repository

    def categories(self):
        row = self.repository.categories()
        return CategoryList(version=row.version, names=row.names) if row else CategoryList(version=0, names=DEFAULT_CATEGORIES)

    def edit_category(self, change: CategoryEdit):
        with self.repository.transaction():
            row = self.repository.categories(lock=True)
            if change.version != (row.version if row else 0):
                raise BankLabelConflict("Danh sách loại đề đã thay đổi. Hãy mở lại.")
            names = list(row.names if row else DEFAULT_CATEGORIES)
            old, new = change.previous, change.name
            if old is None and new is None:
                raise BankLabelConflict("Hãy nhập tên loại đề.")
            if new and (new.casefold() == "chưa phân loại" or any(c in new for c in "|[]")
                        or any(n != old and n.casefold() == new.casefold() for n in names)):
                raise BankLabelConflict("Tên loại đề trùng, dành riêng hoặc chứa ký tự | [ ].")
            if old is None:
                names.append(new)
            else:
                if old not in names:
                    raise BankLabelConflict("Loại đề không còn tồn tại.")
                papers = self.repository.papers_using(old)
                if new is None:
                    if papers:
                        raise BankLabelConflict("Loại này đang được dùng. Hãy đổi tên hoặc chuyển đề trước khi xóa.")
                    names.remove(old)
                else:
                    names[names.index(old)] = new
                    for paper in papers:
                        paper.bank_labels = {**paper.bank_labels, "category": new}
            saved = self.repository.store_categories(row, names)
            return CategoryList(version=saved.version, names=names)

    def list_paper_choices(self, teacher_id: int) -> list[ExamPaperChoice]:
        return [
            ExamPaperChoice(paper_id=paper_id, title=title, labels=labels)
            for paper_id, title, labels in self.repository.list_owned_choices(teacher_id)
        ]

    def classify(self, owner: int, paper_id: int, change: EditLabels) -> ExamPaperChoice:
        with self.repository.transaction():
            catalog = self.repository.categories(lock=True)
            paper = self.repository.lock_bank_paper(owner, paper_id)
            if not paper:
                raise BankPaperMissing("Đề không còn trong kho.")
            current = BankLabels.model_validate(paper.bank_labels) if paper.bank_labels else None
            if current != change.previous and current != change.labels:
                raise BankLabelConflict("Phân loại đã thay đổi. Đóng và mở lại để xem bản mới.")
            if change.labels and change.labels.category not in (catalog.names if catalog else DEFAULT_CATEGORIES):
                raise BankLabelConflict("Loại đề chưa có trong danh sách. Hãy thêm loại đề trước.")
            paper.bank_labels = change.labels.model_dump(mode="json") if change.labels else None
            return ExamPaperChoice(paper_id=paper.id, title=paper.title, labels=change.labels)

    def rename(self, owner: int, paper_id: int, change: RenamePaper) -> ExamPaperChoice:
        """Đổi tên đề trong Kho. Kỳ thi đã phát hành giữ tên riêng nên không đổi theo."""
        title = _clean_title(change.title)
        if not title:
            raise BankLabelConflict("Tên đề không được để trống.")
        with self.repository.transaction():
            paper = self.repository.lock_bank_paper(owner, paper_id)
            if not paper:
                raise BankPaperMissing("Đề không còn trong kho.")
            if paper.title not in (change.previous, title):
                raise BankLabelConflict("Tên đề đã thay đổi. Đóng và mở lại để xem bản mới.")
            paper.title = title
            labels = BankLabels.model_validate(paper.bank_labels) if paper.bank_labels else None
            return ExamPaperChoice(paper_id=paper.id, title=title, labels=labels)

    def hide(self, owner: int, paper_id: int, change: HidePaper) -> None:
        """Ẩn đề khỏi Kho và Tự luyện chung. Kỳ thi, bài tập và lượt luyện đã giao vẫn dùng đề như cũ."""
        with self.repository.transaction():
            paper = self.repository.lock_owned_paper(owner, paper_id)
            if not paper:
                raise BankPaperMissing("Không tìm thấy đề.")
            paper.visibility = "private" if change.hidden else "bank"

    def library(self, owner: int) -> list[BankPaper]:
        return [
            BankPaper(paper_id=key, title=title, labels=labels, draft=status == "draft",
                      practiced=practiced, source_kind=source_kind, created_at=to_center_iso(created),
                      uses=[kind for kind, used in (("exam", tested), ("homework", assigned),
                                                    ("practice", opened_for_practice)) if used],
                      question_count=sum(len(section.get("questions", [])) for section in body.get("sections", [])))
            for (key, title, labels, status, created, practiced, source_kind, body,
                 tested, assigned, opened_for_practice) in self.repository.library(owner)
        ]


def _clean_title(text: str) -> str:
    text = unicodedata.normalize("NFC", text)
    visible = "".join(char for char in text if char.isspace() or unicodedata.category(char) not in ("Cc", "Cf"))
    return " ".join(visible.split())
