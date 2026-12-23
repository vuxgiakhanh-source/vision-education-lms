import hashlib
import re
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, time
from io import BytesIO
from zipfile import ZipFile

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Font, PatternFill
from openpyxl.workbook.defined_name import DefinedName
from openpyxl.worksheet.datavalidation import DataValidation
from sqlalchemy.exc import IntegrityError

from app.core.birth_date import validate_birth_date
from app.core.clock import center_local_now
from app.core.security import INITIAL_STUDENT_PASSWORD, hash_password
from app.models.student import StudentImportReceipt

from .exceptions import (
    ImportProblem,
    StudentClassNotFound,
    StudentClassUnavailable,
    StudentCreationForbidden,
    StudentPhoneTaken,
)
from .repository import ImportRepository
from .schemas import (
    CreateStudentRequest,
    ImportResult,
    StudentClassOption,
    StudentCreateOptions,
    StudentLine,
)

LEGACY_HEADERS = ["Họ và tên", "SĐT học sinh", "SĐT phụ huynh", "Trường", "Khối", "Lớp"]
HEADERS = [*LEGACY_HEADERS, "Ngày sinh"]
LIMIT = 500


def build_template(classes, schools, *, require_class=False):
    book = Workbook()
    sheet = book.active
    sheet.title = "Học sinh"
    sheet.freeze_panes = "A2"
    sheet.append(HEADERS)
    sheet.row_dimensions[1].height = 25
    for cell, width in zip(sheet[1], [32, 21, 22, 38, 12, 32, 18], strict=True):
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = PatternFill("solid", fgColor="174E96")
        sheet.column_dimensions[cell.column_letter].width = width
    for index in range(2, LIMIT + 2):
        sheet.cell(index, 7).number_format = "dd/mm/yyyy"
        for column in (2, 3):
            sheet.cell(index, column).number_format = "@"
    options = book.create_sheet("Lop")
    options.sheet_state = "hidden"
    for col, (key, values) in enumerate([*classes.items(), ("Truong", schools)], 1):
        for index, name in enumerate(values, 1):
            options.cell(index, col, name).data_type = "s"
        letter = chr(64 + col)
        address = f"'Lop'!${letter}$1:${letter}${max(1, len(values))}"
        book.defined_names.add(DefinedName(key, attr_text=address))
    for column, source in [("D", "Truong"), ("E", '"10,11,12"'), ("F", 'INDIRECT("Khoi"&$E2)')]:
        rule = DataValidation(type="list", formula1=source, allow_blank=column == "F" and not require_class, showErrorMessage=False)
        if column == "F":
            rule.showInputMessage = True
            rule.prompt = "Chọn lớp phụ trách." if require_class else "Chọn khối trước. Để trống nếu chưa xếp lớp."
        sheet.add_data_validation(rule)
        rule.add(f"{column}2:{column}{LIMIT + 1}")
    out = BytesIO()
    book.save(out)
    return out.getvalue()


# Share the CPU budget across simultaneous imports. Each student keeps a fresh bcrypt salt.
_import_workers = ThreadPoolExecutor(max_workers=2, thread_name_prefix="student-import")


def _excel_birth_date(value: object) -> date:
    if isinstance(value, datetime) and value.time() == time.min:
        value = value.date()
    if isinstance(value, str) and re.fullmatch(r"[0-9]{1,2}/[0-9]{1,2}/[0-9]{4}", value.strip()):
        value = datetime.strptime(value.strip(), "%d/%m/%Y").date()
    if type(value) is not date:
        raise ValueError("Ngày sinh cần có dạng DD/MM/YYYY.")
    return validate_birth_date(value)


def read_rows(data: bytes):
    try:
        with ZipFile(BytesIO(data)) as archive:
            if len(archive.infolist()) > 100 or sum(f.file_size for f in archive.infolist()) > 12_000_000:
                raise ImportProblem("File quá lớn. Hãy dùng biểu mẫu gốc.")
        book = load_workbook(BytesIO(data), read_only=True, keep_links=False)
        try:
            sheet = book.worksheets[0]
            sheet.reset_dimensions()
            lines = sheet.iter_rows()
            headers = [cell.value for cell in next(lines)]
            if headers not in (HEADERS, LEGACY_HEADERS):
                raise ImportProblem("Hãy giữ nguyên tiêu đề của biểu mẫu 7 cột hoặc mẫu cũ 6 cột.")
            rows = []
            for number, cells in enumerate(lines, 2):
                if number > LIMIT + 1:
                    raise ImportProblem("Chỉ nhập tối đa 500 học sinh ở dòng 2–501.")
                if any(cell.data_type in ("f", "e") for cell in cells):
                    raise ImportProblem(f"Dòng {number} có công thức hoặc lỗi Excel. Hãy dán giá trị.")
                values = [str(c.value).strip() if c.value is not None else "" for c in cells]
                if not any(values):
                    continue
                if any(values[len(headers):]):
                    raise ImportProblem(f"Dòng {number} vượt quá {len(headers)} cột.")
                name, phone, parent, school, grade, group = (values + [""] * 6)[:6]
                row = StudentLine(line=number, name=name, phone=phone, parent=parent,
                                  school=school, grade=grade, classroom=group)
                if len(values) > 6 and values[6]:
                    try:
                        row.date_of_birth = _excel_birth_date(cells[6].value)
                    except ValueError:
                        row.errors.append("Ngày sinh không hợp lệ hoặc ở tương lai. Ví dụ đúng: 4/3/2010")
                rows.append(row)
            if not rows:
                raise ImportProblem("File chưa có học sinh. Hãy điền dữ liệu từ dòng 2.")
            return rows
        finally:
            book.close()
    except ImportProblem:
        raise
    except Exception as exc:
        raise ImportProblem("Không đọc được file Excel. Hãy dùng file .xlsx theo mẫu.") from exc


class ImportService:
    def __init__(self, repo: ImportRepository, assistant: int | None):
        self.assistant = assistant
        self.repo = repo

    def create_options(self) -> StudentCreateOptions:
        now = center_local_now()
        with self.repo.transaction():
            groups = self.repo.classes(now, assistant=self.assistant)
            counts = self.repo.counts([group.id for group in groups], now)
            return StudentCreateOptions(
                class_required=self.assistant is not None,
                schools=self.repo.schools(),
                classes=[StudentClassOption(id=group.id, name=group.name, grade=group.grade,
                                            count=counts.get(group.id, 0), capacity=group.default_capacity)
                         for group in groups],
            )

    def create_student(self, request: CreateStudentRequest) -> int:
        if self.assistant is not None and request.class_id is None:
            raise StudentCreationForbidden("Trợ giảng cần chọn lớp phụ trách.")
        row = StudentLine(line=1, name=request.name, phone=request.phone, school=request.school,
                          parent=request.parent or "", grade=str(request.grade), classroom="",
                          class_id=request.class_id, date_of_birth=request.date_of_birth)
        digest = hash_password(INITIAL_STUDENT_PASSWORD)
        try:
            with self.repo.transaction():
                # Khóa cùng dòng lớp với luồng nhập Excel và chuyển lớp cố định.
                group = self.repo.lock_class(request.class_id) if request.class_id is not None else None
                if self.assistant is not None and (not group or group.assistant_id != self.assistant):
                    raise StudentClassNotFound("Không tìm thấy lớp học.")
                now = center_local_now()
                if self.repo.existing([request.phone]):
                    raise StudentPhoneTaken
                if request.class_id is not None:
                    if (group is None or group.grade != request.grade or group.starts_at > now
                            or (group.ends_at is not None and group.ends_at <= now)):
                        raise StudentClassUnavailable("Lớp đã chọn không còn hoạt động hoặc không thuộc khối này.")
                    if self.repo.counts([group.id], now).get(group.id, 0) >= group.default_capacity:
                        raise StudentClassUnavailable("Lớp đã đủ sĩ số.")
                student_id, = self.repo.insert([row], [digest], now)
        except IntegrityError as exc:
            # Sau rollback, kiểm tra trường hợp request khác vừa tạo cùng số điện thoại.
            with self.repo.transaction():
                if self.repo.existing([request.phone]):
                    raise StudentPhoneTaken from exc
            raise
        return student_id

    def template(self):
        with self.repo.transaction():
            groups = self.repo.classes(center_local_now(), assistant=self.assistant)
            names = {f"Khoi{grade}": sorted({c.name for c in groups if c.grade == grade})
                     for grade in (10, 11, 12)}
            schools = self.repo.schools()
        return build_template(names, schools, require_class=self.assistant is not None)

    def validate(self, rows, now):
        groups = defaultdict(list)
        for group in self.repo.classes(now, assistant=self.assistant):
            groups[group.name.strip().casefold()].append(group)
        phones = Counter(r.phone for r in rows)
        existing = self.repo.existing(list(phones))
        assigned = defaultdict(list)
        for r in rows:
            # Preserve Excel date errors. Only error-free rows reach the second validation.
            r.class_id = None
            for value, label in [(r.name, "Họ tên"), (r.school, "Trường")]:
                if not value or len(value) > 255:
                    r.errors.append(f"{label} cần từ 1 đến 255 ký tự")
            if not re.fullmatch("0[0-9]{9}", r.phone):
                r.errors.append("SĐT học sinh cần 10 số, bắt đầu bằng 0")
            elif r.phone in existing:
                r.errors.append("SĐT đã có tài khoản")
            elif phones[r.phone] > 1:
                r.errors.append("SĐT trùng trong file")
            if r.parent and not re.fullmatch("0[0-9]{9}", r.parent):
                r.errors.append("SĐT phụ huynh cần 10 số, bắt đầu bằng 0")
            if r.grade not in ("10", "11", "12"):
                r.errors.append("Chọn khối 10, 11 hoặc 12")
            if not r.classroom:
                if self.assistant is not None:
                    r.errors.append("Trợ giảng cần chọn lớp phụ trách")
                continue
            choices = groups[r.classroom.casefold()]
            matched = [c for c in choices if str(c.grade) == r.grade]
            if not choices:
                r.errors.append("Không tìm thấy lớp đang hoạt động")
            elif not matched:
                r.errors.append("Lớp không thuộc khối đã chọn")
            elif len(matched) > 1:
                r.errors.append("Có nhiều lớp cùng tên và khối")
            else:
                r.class_id = matched[0].id
                assigned[r.class_id].append((r, matched[0].default_capacity))
        counts = self.repo.counts(list(assigned), now)
        for class_id, members in assigned.items():
            free = max(0, members[0][1] - counts.get(class_id, 0))
            if len(members) > free:
                for member, _ in members:
                    member.errors.append(f"Lớp còn {free} chỗ, file có {len(members)} em")
        return self._digest(rows)

    @staticmethod
    def _digest(rows: list[StudentLine]) -> str:
        # Preserve existing receipts for imports without birthdays.
        payload = [row.model_dump(exclude={"date_of_birth"} if row.date_of_birth is None else set()) for row in rows]
        return hashlib.sha256(repr(payload).encode()).hexdigest()

    def _recover(self, rows: list[StudentLine], fingerprint: str | None, receipt: StudentImportReceipt) -> ImportResult:
        if self.assistant is not None and not self.repo.manages_import(self.assistant, receipt.class_ids):
            raise StudentCreationForbidden("Bạn không còn phụ trách đủ các lớp trong danh sách.")
        if fingerprint is not None and fingerprint != receipt.fingerprint:
            raise ImportProblem("Dữ liệu đã thay đổi hoặc có lỗi. Hãy kiểm tra lại file.")
        for row, class_id in zip(rows, receipt.class_ids, strict=True):
            row.class_id = class_id
        return ImportResult(rows=rows, fingerprint=receipt.fingerprint, passwords=[INITIAL_STUDENT_PASSWORD] * len(rows))

    def process(self, data: bytes, fingerprint: str | None, teacher_id: int) -> ImportResult:
        rows = read_rows(data)
        input_digest = self._digest(rows)
        with self.repo.transaction():
            receipt = self.repo.receipt(teacher_id, input_digest)
            if receipt is not None:
                return self._recover(rows, fingerprint, receipt)
            digest = self.validate(rows, center_local_now())
        result = ImportResult(rows=rows, fingerprint=digest)
        if fingerprint is None:
            return result
        if fingerprint != digest or any(r.errors for r in rows):
            raise ImportProblem("Dữ liệu đã thay đổi hoặc có lỗi. Hãy kiểm tra lại file.")
        # Băm trước khi khóa lớp để không giữ connection trong lúc chạy bcrypt.
        passwords = [INITIAL_STUDENT_PASSWORD] * len(rows)
        hashes = list(_import_workers.map(hash_password, passwords, buffersize=4))
        try:
            with self.repo.transaction():
                # Kiểm tra lại sau khóa vì một lượt gửi khác có thể đã lưu trong lúc băm mật khẩu.
                self.repo.lock_importer(teacher_id)
                # Under REPEATABLE READ even a missing receipt starts a snapshot.
                # Lock the previewed classes first, then recheck the receipt, IDs and seats.
                self.repo.lock_destinations(rows)
                receipt = self.repo.receipt(teacher_id, input_digest)
                if receipt is not None:
                    return self._recover(rows, fingerprint, receipt)
                now = center_local_now()
                if self.validate(rows, now) != digest:
                    raise ImportProblem("Sĩ số, lớp hoặc tài khoản đã thay đổi. Hãy kiểm tra lại.")
                self.repo.insert(rows, hashes, now)
                self.repo.record_import(teacher_id, input_digest, digest, rows)
        except IntegrityError as exc:
            raise ImportProblem("Không thể lưu danh sách. Hãy kiểm tra lại số điện thoại trùng.") from exc
        result.passwords = passwords
        return result
