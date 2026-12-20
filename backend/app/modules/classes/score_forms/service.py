from app.core.clock import center_local_now

from .exceptions import FormConflict, FormUnavailable


class ScoreFormService:
    def __init__(self, repository, attendance):
        self.repo = repository
        self.attendance = attendance

    def _load(self, sid, teacher=None, *, lock=False):
        lesson = self.attendance.repository.get_session(sid, lock=lock)
        if lesson is None:
            raise FormUnavailable("Không tìm thấy buổi học.")
        if not self.repo.ready():
            raise FormUnavailable("Cần cập nhật cơ sở dữ liệu để dùng phiếu nhập điểm.")
        form = self.repo.form(sid)
        if form and teacher is not None and form.teacher_id != teacher:
            raise FormUnavailable("Phiếu do giáo viên khác quản lý.")
        return form

    @staticmethod
    def _values(items, marks, uid, closed):
        return [float(mark.score) if (mark := marks.get((uid, item.id))) else 0 if closed else None
                for item in items]

    def teacher_state(self, sid, teacher):
        with self.repo.transaction():
            form = self._load(sid, teacher)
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
            return [self._lesson(row) for row in self.repo.student_forms([student])]

    def updates(self, watchers):
        # Compare only open forms. Load history once per affected student on change or reconnect.
        with self.repo.transaction():
            ready = self.repo.ready()
            current = self.repo.open_by_student({uid for uid, _ in watchers}) if ready else {}
            changed = {uid for uid, previous in watchers if current.get(uid, {}) != previous}
            lists = {}
            if ready and changed:
                for row in self.repo.student_forms(changed):
                    lists.setdefault((row.student_id, row.access_version), []).append(self._lesson(row))
            return current, lists

    def view(self, sid, teacher=None, student=None, *, access_version=None):
        with self.repo.transaction():
            if access_version is not None and not self.repo.teacher_active(teacher, access_version):
                raise FormUnavailable("Phiên đăng nhập không còn hiệu lực.")
            form = self._load(sid, teacher)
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
            return dict(**data, version=form.version if form else 0, rows=rows,
                        marked_students=len({uid for uid, _ in marks}))

    def _check_version(self, sid, form, data):
        # A replacement form on the same lesson starts at version 1 again.
        items = self.repo.items(sid)
        if (data.version != (form.version if form else 0)
                or data.first_item != (items[0].id if items else None)):
            raise FormConflict("Phiếu đã thay đổi. Hãy tải lại.")
        return items

    def remove(self, sid, teacher, data):
        with self.repo.transaction():
            form = self._load(sid, teacher, lock=True)
            if not form or form.closed_at:
                raise FormConflict("Phiếu đã chốt hoặc không còn tồn tại.")
            self._check_version(sid, form, data)
            if data.confirmed_students != len({uid for uid, _ in self.repo.marks(sid)}):
                raise FormConflict("Hãy kiểm tra lại số học sinh có điểm trước khi xóa.")
            self.repo.remove(sid)

    def add(self, sid, teacher, data):
        with self.repo.transaction():
            form = self._load(sid, teacher, lock=True)
            if form and form.closed_at:
                raise FormConflict("Phiếu đã thay đổi. Hãy tải lại.")
            titles = [item.title for item in self._check_version(sid, form, data)] + data.titles
            if len(titles) > 50 or len({title.casefold() for title in titles}) != len(titles):
                raise FormConflict("Mỗi phiếu tối đa 50 bài và tên bài không được trùng.")
            self.repo.add_items(sid, teacher, data.titles, form)

    def submit(self, sid, uid, data, teacher=None):
        with self.repo.transaction():
            if not self.repo.lock_submission(sid, uid):
                raise FormUnavailable("Chỉ nhập điểm khi đã được điểm danh có mặt.")
            form = self._load(sid, teacher)
            if not form:
                raise FormUnavailable("Chỉ nhập điểm khi đã được điểm danh có mặt.")
            if form.closed_at and teacher is None:
                raise FormConflict("Cô đã chốt phiếu. Em hãy liên hệ cô để sửa điểm.")
            items = self.repo.items(sid)
            marks = self.repo.marks(sid, uid)
            old = [mark.score if (mark := marks.get((uid, item.id))) else 0 if form.closed_at else None
                   for item in items]
            if data.items != [item.id for item in items] or len(data.scores) != len(items) or data.previous != old:
                raise FormConflict("Bài hoặc điểm đã thay đổi. Hãy tải lại trước khi sửa.")
            if not any(v is not None for v in data.scores) or any(
                a is not None and b is None for a, b in zip(old, data.scores)
            ):
                raise FormConflict("Nhập điểm cho bài đã làm. Không làm bài thì nhập 0.")
            for item, before, value in zip(items, old, data.scores):
                if value != before:
                    self.repo.save(uid, item, value, marks.get((uid, item.id)))
            self.repo.advance_version(sid)

    def close(self, sid, teacher, data):
        with self.repo.transaction():
            form = self._load(sid, teacher, lock=True)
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
            form.version += 1
