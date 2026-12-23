from app.core.clock import center_local_now
from app.core.enums.user_role import UserRole
from app.modules.notifications.student import grade_notice

from .exceptions import FormConflict, FormForbidden, FormUnavailable

MAX_ITEMS = 50


class ScoreFormService:
    def __init__(self, repository, attendance, *, role: UserRole):
        self.repo = repository
        self.attendance = attendance
        self.role = role

    def _load(self, sid, *, lock=False):
        # Staff access follows the duty assignment. teacher_id records the original creator.
        lesson = self.attendance.repository.get_session(sid, lock=lock)
        if lesson is None:
            raise FormUnavailable("Không tìm thấy buổi học.")
        if not self.repo.ready():
            raise FormUnavailable("Cần cập nhật cơ sở dữ liệu để dùng phiếu nhập điểm.")
        return self.repo.form(sid)

    def _manages(self, sid):
        # Trợ giảng phụ trách lớp có quyền như giáo viên (người dùng chốt 23/12); nhận làm thay một buổi thì không.
        if self.role == UserRole.TEACHER:
            return True
        assistant = self.attendance.repository.assistant
        return assistant is not None and self.repo.class_assistant(sid) == assistant

    @staticmethod
    def _values(items, marks, uid, closed):
        return [float(mark.score) if (mark := marks.get((uid, item.id))) else 0 if closed else None
                for item in items]

    def teacher_state(self, sid):
        with self.repo.transaction():
            form = self._load(sid)
            if not form:
                return None
            return form.version, self.repo.first_item_id(sid), self.repo.attendance_state(sid)

    @staticmethod
    def _lesson(row):
        return dict(id=row.id, name=row.name, starts_at=row.starts_at, closed_at=row.closed_at,
                    last_item=row.last_item)

    def available(self, student):
        with self.repo.transaction():
            if not self.repo.ready():
                return []
            viewers = self.repo.form_viewers([student])
            return [self._lesson(row) for row in self.repo.student_forms(viewers.keys())]

    def updates(self, watchers):
        # Read the shared metadata only once per lesson. The order and every
        # displayed field matter, even after closing and correcting attendance.
        with self.repo.transaction():
            if not self.repo.ready():
                return {}, {}
            viewers = self.repo.form_viewers({uid for uid, _ in watchers})
            current = {}
            lessons = {}
            versions = {}
            for row in self.repo.student_forms(viewers.keys()):
                lessons[row.id] = self._lesson(row)
                signature = (row.starts_at, row.name, row.closed_at, row.last_item)
                for uid, version in viewers[row.id]:
                    versions[uid] = version
                    current.setdefault(uid, {})[row.id] = (version, signature)
            changed = {uid for uid, previous in watchers if current.get(uid, {}) != previous}
            lists = {(uid, versions[uid]): [lessons[sid] for sid in current[uid]]
                     for uid in sorted(changed) if uid in current}
            return current, lists

    def student_sheets(self, sid, viewers):
        with self.repo.transaction():
            form = self._load(sid)
            if not form:
                return {}
            allowed = {(uid, version) for uid, version in self.repo.viewers(sid, {uid for uid, _ in viewers})
                       if (uid, version) in viewers}
            if not allowed:
                return {}
            items = self.repo.items(sid)
            closed = form.closed_at is not None
            marks = self.repo.marks(sid, {uid for uid, _ in allowed})
            fields = [dict(id=i.id, title=i.title) for i in items]
            return {
                (uid, version): dict(items=fields, closed=closed, scores=self._values(items, marks, uid, closed))
                for uid, version in allowed
            }

    def view(self, sid, teacher=None, student=None, *, access_version=None):
        with self.repo.transaction():
            if access_version is not None and not self.repo.teacher_active(teacher, access_version):
                raise FormUnavailable("Phiên đăng nhập không còn hiệu lực.")
            form = self._load(sid)
            if student is not None and (not form or not self.repo.present(sid, student)):
                raise FormUnavailable("Phiếu chỉ dành cho học sinh có mặt.")
            items = self.repo.items(sid)
            closed = bool(form and form.closed_at)
            marks = self.repo.marks(sid, student)
            data = dict(items=[dict(id=i.id, title=i.title) for i in items], closed=closed)
            if student is not None:
                return dict(**data, scores=self._values(items, marks, student, closed))
            rows = []
            for row in self.attendance.get_attendance(sid).students:
                if row.assignment == "transferred_out":
                    continue
                rows.append(dict(id=row.student_id, name=row.full_name, present=row.present, absent=row.absent,
                                 scores=self._values(items, marks, row.student_id, closed) if row.present else []))
            # Attendance and the submitted version are checked again when closing.
            is_teacher = self._manages(sid)
            permissions = dict(
                can_add_items=not closed and len(items) < MAX_ITEMS,
                can_edit_scores=bool(items) and (not closed or is_teacher),
                can_close=bool(items) and not closed,
                can_delete=is_teacher and bool(items) and not closed,
            )
            return dict(**data, version=form.version if form else 0, rows=rows, permissions=permissions,
                        marked_students=len({uid for uid, _ in marks}))

    def _check_version(self, sid, form, data):
        # A replacement form on the same lesson starts at version 1 again.
        items = self.repo.items(sid)
        if (data.version != (form.version if form else 0)
                or data.first_item != (items[0].id if items else None)):
            raise FormConflict("Phiếu đã thay đổi. Hãy tải lại.")
        return items

    def remove(self, sid, data):
        with self.repo.transaction():
            form = self._load(sid, lock=True)
            if not self._manages(sid):
                raise FormForbidden("Chỉ giáo viên hoặc trợ giảng phụ trách lớp được xóa phiếu nhập điểm.")
            if not form or form.closed_at:
                raise FormConflict("Phiếu đã chốt hoặc không còn tồn tại.")
            self._check_version(sid, form, data)
            if data.confirmed_students != len({uid for uid, _ in self.repo.marks(sid)}):
                raise FormConflict("Hãy kiểm tra lại số học sinh có điểm trước khi xóa.")
            self.repo.remove(sid)

    def _item(self, sid, item_id, data):
        form = self._load(sid, lock=True)
        if not form:
            raise FormConflict("Phiếu đã thay đổi. Hãy tải lại.")
        items = self._check_version(sid, form, data)
        item = next((i for i in items if i.id == item_id), None)
        if item is None:
            raise FormConflict("Bài đã thay đổi. Hãy tải lại.")
        return form, items, item

    def rename_item(self, sid, item_id, data):
        """Lát 4.4: đổi tên cột không đụng tới điểm. Sau khi chốt chỉ người quản lý lớp được đổi."""
        with self.repo.transaction():
            form, items, item = self._item(sid, item_id, data)
            if form.closed_at and not self._manages(sid):
                raise FormForbidden("Chỉ giáo viên hoặc trợ giảng phụ trách lớp được sửa phiếu đã chốt.")
            if any(other.id != item.id and other.title.casefold() == data.title.casefold() for other in items):
                raise FormConflict("Tên bài không được trùng.")
            if item.title != data.title:
                item.title = data.title
                form.version += 1

    def remove_item(self, sid, item_id, data):
        """Lát 4.4: chỉ xóa cột chưa có điểm nào, khi phiếu còn mở. Phiếu đã chốt coi ô trống là 0 nên không xóa."""
        with self.repo.transaction():
            form, items, item = self._item(sid, item_id, data)
            if form.closed_at:
                raise FormConflict("Phiếu đã chốt. Không xóa bài sau khi chốt.")
            if len(items) == 1:
                raise FormConflict("Phiếu chỉ còn một bài. Hãy xóa cả phiếu nếu không dùng.")
            if self.repo.item_marked(item.id):
                raise FormConflict("Bài đã có điểm. Chỉ xóa được bài chưa có điểm nào.")
            self.repo.remove_item(item)
            form.version += 1

    def add(self, sid, teacher, data):
        with self.repo.transaction():
            if data.version == 0 and self.repo.lock_creator(teacher, self.role) is None:
                raise FormUnavailable("Tài khoản không còn quyền tạo phiếu.")
            form = self._load(sid, lock=True)
            if form and form.closed_at:
                raise FormConflict("Phiếu đã thay đổi. Hãy tải lại.")
            titles = [item.title for item in self._check_version(sid, form, data)] + data.titles
            if len(titles) > MAX_ITEMS or len({title.casefold() for title in titles}) != len(titles):
                raise FormConflict(f"Mỗi phiếu tối đa {MAX_ITEMS} bài và tên bài không được trùng.")
            self.repo.add_items(sid, teacher, data.titles, form)

    def submit(self, sid, uid, data):
        errors = self.submit_batch(sid, {uid: data})
        if uid in errors:
            raise errors[uid]

    def submit_batch(self, sid, submissions):
        with self.repo.transaction():
            present = self.repo.lock_submissions(sid, sorted(submissions))
            errors = {uid: FormUnavailable("Chỉ nhập điểm khi đã được điểm danh có mặt.")
                      for uid in submissions if uid not in present}
            if not present:
                return errors
            form = self._load(sid)
            if not form:
                raise FormUnavailable("Chỉ nhập điểm khi đã được điểm danh có mặt.")
            if form.closed_at:
                if self.role == UserRole.STUDENT:
                    raise FormConflict("Cô đã chốt phiếu. Em hãy liên hệ cô để sửa điểm.")
                if not self._manages(sid):
                    raise FormForbidden("Chỉ giáo viên hoặc trợ giảng phụ trách lớp được sửa điểm sau khi chốt phiếu.")
            items = self.repo.items(sid)
            marks = self.repo.marks(sid, present)
            ids = [item.id for item in items]
            edited = []
            for uid in sorted(present):
                data = submissions[uid]
                old = [mark.score if (mark := marks.get((uid, item.id))) else 0 if form.closed_at else None
                       for item in items]
                if data.items != ids or len(data.scores) != len(items) or data.previous != old:
                    errors[uid] = FormConflict("Bài hoặc điểm đã thay đổi. Hãy tải lại trước khi sửa.")
                    continue
                if not any(v is not None for v in data.scores) or any(
                    a is not None and b is None for a, b in zip(old, data.scores)
                ):
                    errors[uid] = FormConflict("Nhập điểm cho bài đã làm. Không làm bài thì nhập 0.")
                    continue
                if form.closed_at and old != data.scores:
                    edited.append(uid)
                for item, before, value in zip(items, old, data.scores):
                    if value != before:
                        self.repo.save(uid, item, value, marks.get((uid, item.id)))
            if edited:
                grade_notice(self.repo.db, sid, edited, edited=True)
            accepted = len(submissions) - len(errors)
            if accepted:
                self.repo.advance_version(sid, accepted)
            return errors

    def close(self, sid, data):
        with self.repo.transaction():
            form = self._load(sid, lock=True)
            self._check_version(sid, form, data)
            if not form or form.closed_at:
                raise FormConflict("Phiếu đã thay đổi. Hãy tải lại trước khi chốt.")
            rows = [row for row in self.attendance.get_attendance(sid).students if row.assignment != "transferred_out"]
            present = sorted(row.student_id for row in rows if row.present)
            if not present or any(not row.present and not row.absent for row in rows):
                raise FormConflict("Hoàn tất điểm danh trước khi chốt phiếu.")
            if present != sorted(data.present):
                raise FormConflict("Điểm danh đã thay đổi. Hãy tải lại trước khi chốt.")
            form.closed_at = center_local_now()
            grade_notice(self.repo.db, sid, present)
            form.version += 1
