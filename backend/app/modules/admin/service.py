from collections import defaultdict
from secrets import token_urlsafe

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.core import clock
from app.core.activity import online, record
from app.core.system_settings import Options, Rights
from app.core.clock import center_local_now, to_center_iso
from app.core.enums.user_role import UserRole
from app.core.security import INITIAL_STUDENT_PASSWORD, hash_password
from app.models.admin import AdminSettings
from app.models.auth_session import RefreshToken
from app.models.student import Student
from app.models.user import FORMER_STUDENT, User
from app.modules.students.teacher.enrollment.repository import EnrollmentRepository
from app.modules.auth.session.repository import SessionRepository

from .exceptions import Conflict, Denied
from .repository import AdminRepository
from .schemas import Change


class AdminService:
    def __init__(self, repo: AdminRepository, identity, ip):
        self.repo = repo
        self.db = repo.db
        self.identity = identity
        self.ip = ip
        self.root = identity.role == UserRole.ADMIN

    def access(self, right=None, *, write=False):
        if self.identity.role == UserRole.STUDENT or self.identity.must_change_password:
            raise Denied("Không có quyền quản trị.")
        row = self.repo.settings(write)
        if write:
            actor = self.repo.user(self.identity.user_id)
            if not actor or not actor.is_active or actor.role != self.identity.role or (
                actor.access_version != self.identity.access_version or actor.must_change_password
            ):
                raise Denied("Phiên quản trị đã thay đổi.")
        config = Options.model_validate(row.data if row else {})
        rights = (Rights(accounts=True, manage=True, journal=True) if self.root else
                  config.teacher_rights if self.identity.role == UserRole.TEACHER else config.assistant_rights)
        if right and not self.root and not getattr(rights, right, False):
            raise Denied("Bạn chưa được cấp quyền này.")
        return config, rights, row

    def log(self, area, action, target, changes, status=200):
        record(self.db, self.identity.user_id, self.identity.role.value, area, action, target,
               status, self.ip, changes)

    def save(self, request):
        with self.db.begin():
            old, _, row = self.access("root", write=True)
            if request.version != (row.version if row else 0):
                raise Conflict("Cấu hình đã thay đổi. Tải lại trước khi lưu.")
            before = old.model_dump(mode="json")
            data = request.data.model_dump(mode="json")
            changed = {k: [before[k], v] for k, v in data.items() if v != before[k]}
            if row is None:
                row = AdminSettings(id=1)
                self.db.add(row)
            row.version, row.data = request.version + 1, data
            self.log("Cấu hình", "Cập nhật cấu hình", "Hệ thống", changed)
            return {"version": row.version, "data": data}

    def accounts(self):
        _, rights, _ = self.access("accounts")
        now = center_local_now()
        last = self.repo.last_logins()
        present = online(self.db, now)
        directory = self.repo.directory(now)
        sessions = defaultdict(list)
        for item in self.repo.sessions(now):
            sessions[item.user_id].append(dict(id=item.id, created=to_center_iso(item.created_at),
                                               expires=to_center_iso(item.expires_at)))
        q = select(User).where(~User.phone_number.startswith(FORMER_STUDENT)).order_by(User.id.desc())
        if not self.root:
            q = q.where(User.role == UserRole.STUDENT)
        return [dict(id=u.id, name=u.full_name, phone=u.phone_number, role=u.role.value,
                     version=u.access_version, active=u.is_active, online=u.id in present,
                     classroom=directory.get(u.id, {}).get("classroom"), grade=directory.get(u.id, {}).get("grade"),
                     last=to_center_iso(last[u.id]) if u.id in last else None,
                     created=u.created_at.isoformat() + "Z" if u.created_at else None,
                     sessions=sessions[u.id] if rights.manage else []) for u in self.db.scalars(q)]

    def lock_preview(self, uid):
        if self.identity.role != UserRole.TEACHER:
            raise Denied("Chỉ giáo viên được khóa trợ giảng tại đây.")
        with self.db.begin():
            self.access()
            user = self.db.get(User, uid)
            if not user or user.role != UserRole.TEACHING_ASSISTANT:
                raise Denied("Chỉ được khóa tài khoản trợ giảng.")
            classes, upcoming = self.repo.assistant_duties(uid, clock.center_local_now())
            return dict(name=user.full_name, version=user.access_version, active=user.is_active,
                        classes=classes, upcoming=upcoming)

    def lock_assistant(self, uid, version):
        if self.identity.role != UserRole.TEACHER:
            raise Denied("Chỉ giáo viên được khóa trợ giảng tại đây.")
        with self.db.begin():
            self.access(write=True)
            user = self.repo.user(uid)
            if not user or user.role != UserRole.TEACHING_ASSISTANT:
                raise Denied("Chỉ được khóa tài khoản trợ giảng.")
            if user.access_version != version or not user.is_active:
                raise Conflict("Trạng thái tài khoản đã thay đổi.")
            self._set_active(user, False)
            user.access_version += 1
            SessionRepository(self.db).revoke_user(uid, center_local_now())
            self.log("Tài khoản", "Khóa", f"#{uid} · {user.full_name}"[:255],
                     {"Cho phép đăng nhập": [True, False]}, 204)

    def _set_active(self, user, active):
        if user.role == UserRole.TEACHING_ASSISTANT:
            self.repo.track_assistant_lock(user.id, active, clock.center_local_now())
        user.is_active = active

    def promote_student(self, uid, version, enrollment_version):
        if not self.root:
            raise Denied("Chỉ admin được chuyển học sinh thành trợ giảng.")
        secret = token_urlsafe(12)
        digest = hash_password(secret)
        with self.db.begin():
            self.access("root", write=True)
            repo = EnrollmentRepository(self.db)
            student = repo.student(uid, lock=True)
            user = self.repo.user(uid)
            if (not student or not user or user.role != UserRole.STUDENT
                    or user.phone_number.startswith(FORMER_STUDENT)
                    or user.access_version != version or student.enrollment_version != enrollment_version):
                raise Conflict("Hồ sơ đã thay đổi. Hãy tải lại.")
            now = clock.center_local_now()
            finished = uid in repo.finished_ids(now, uid)
            if not user.is_active:
                raise Conflict("Cần mở khóa tài khoản trước khi chuyển thành trợ giảng.")
            if not finished and not student.withdrawn_at:
                raise Conflict("Chỉ chuyển học sinh đã học xong hoặc đã nghỉ học.")
            for row in repo.enrollments(uid, now, lock=True):
                end = repo.classes.senior_class_end(row.class_id)
                if not end or end > now or row.starts_at >= end:
                    raise Conflict("Học sinh còn ghi danh. Hãy kiểm tra lại lớp.")
                row.ends_at = end
            # Never give staff access to files and exam papers owned by the student ID.
            phone = user.phone_number
            user.phone_number = f"{FORMER_STUDENT}{uid}:{phone}"
            user.is_active = False
            user.access_version += 1
            student.enrollment_version += 1
            SessionRepository(self.db).revoke_user(uid, now)
            self.db.flush()
            staff = User(full_name=user.full_name, phone_number=phone, role=UserRole.TEACHING_ASSISTANT,
                         hashed_password=digest, must_change_password=True, is_active=True)
            self.db.add(staff)
            self.db.flush()
            self.log("Tài khoản", "Chuyển thành trợ giảng", f"#{uid} · {user.full_name}"[:255],
                     {"Mã tài khoản": [uid, staff.id]})
            return {"id": staff.id, "temporary_password": secret}

    def unlock_student(self, uid, version):
        """Mở khóa tài khoản học sinh từ trang Lưu trữ, cùng quyền và kiểm phiên bản như admin."""
        return self.mutate(Change(action="unlock", version=version), uid, student_only=True)

    def mutate(self, body, uid=None, *, student_only=False):
        create = uid is None
        action = "create" if create else body.action
        person = body if create else body.person
        if action == "edit" and not person:
            raise Conflict("Thiếu thông tin tài khoản.")
        # Never hold a DB connection while computing bcrypt.
        secret = None
        if create:
            secret = INITIAL_STUDENT_PASSWORD if person.role == UserRole.STUDENT.value else token_urlsafe(12)
        if action == "reset":
            with self.db.begin():
                reset_role = self.db.scalar(select(User.role).where(User.id == uid))
            secret = INITIAL_STUDENT_PASSWORD if reset_role == UserRole.STUDENT else token_urlsafe(12)
        digest = hash_password(secret) if secret else None
        try:
            with self.db.begin():
                self.access("root" if create else "manage", write=True)
                if create:
                    if person.role == "student":
                        if not person.grade:
                            raise Conflict("Cần chọn khối học sinh.")
                        if not person.school:
                            raise Conflict("Cần nhập trường đang học của học sinh.")
                    user = User(role=UserRole(person.role), hashed_password=digest, is_active=True,
                                access_version=0, must_change_password=True)
                else:
                    user = self.repo.user(uid)
                    if student_only and (not user or user.role != UserRole.STUDENT):
                        raise Denied("Chỉ được mở khóa tài khoản học sinh.")
                    if not user or user.phone_number.startswith(FORMER_STUDENT) or user.role == UserRole.ADMIN or (
                        not self.root and (user.role != UserRole.STUDENT or action == "edit")
                    ):
                        raise Denied("Không được thay đổi tài khoản này.")
                    if user.access_version != body.version or (action == "reset" and user.role != reset_role):
                        raise Conflict("Tài khoản đã thay đổi. Tải lại danh sách.")
                changes = {}
                if action in ("create", "edit"):
                    role = UserRole(person.role)
                    if not create and (role == UserRole.STUDENT) != (user.role == UserRole.STUDENT):
                        raise Denied("Không thể chuyển giữa hồ sơ học sinh và nhân sự.")
                    if role == UserRole.TEACHER and (create or user.role != role) and self.db.scalar(select(User.id).where(
                        User.role == role, User.id != (uid or -1)).limit(1)):
                        raise Conflict("Trung tâm đã có giáo viên chính.")
                    changes = {"Họ tên": [user.full_name, person.name],
                               "Vai trò": [None if create else user.role.value, role.value],
                               "Điện thoại": [user.phone_number, person.phone]}
                    user.full_name, user.phone_number, user.role = person.name, person.phone, role
                    # access(write=True) holds the singleton settings lock across the role check and insert.
                    if create:
                        self.db.add(user)
                    self.db.flush()
                    if create and role == UserRole.STUDENT:
                        self.db.add(Student(user_id=user.id, grade=person.grade, date_of_birth=person.date_of_birth,
                                            school_name=person.school, parent_phone=person.parent))
                    elif not create and role == UserRole.STUDENT:
                        student = self.db.get(Student, uid, with_for_update=True)
                        if student:
                            student.profile_version += 1
                if action in ("lock", "unlock"):
                    active = action == "unlock"
                    if active == user.is_active:
                        raise Conflict("Trạng thái đã thay đổi. Hãy tải lại.")
                    changes = {"Cho phép đăng nhập": [user.is_active, active]}
                    self._set_active(user, active)
                if action == "reset":
                    user.hashed_password = digest
                    user.must_change_password = True
                    user.failed_login_count, user.last_failed_login_at = 0, None
                if action == "session":
                    token = self.db.get(RefreshToken, body.session_id, with_for_update=True) if body.session_id else None
                    if not token or token.user_id != uid or token.revoked_at or token.expires_at <= center_local_now():
                        raise Conflict("Phiên đã kết thúc hoặc đã làm mới. Tải lại danh sách.")
                    SessionRepository(self.db).revoke_family(token.family, center_local_now())
                elif not create:
                    user.access_version += 1
                    SessionRepository(self.db).revoke_user(uid, center_local_now())
                labels = {"create": "Tạo tài khoản", "edit": "Sửa tài khoản", "reset": "Đặt lại mật khẩu",
                          "lock": "Khóa", "unlock": "Mở khóa", "session": "Thu hồi phiên ghi nhớ",
                          "revoke": "Thu hồi mọi phiên"}
                self.log("Tài khoản", labels[action], f"#{user.id} · {user.full_name}"[:255], changes,
                         201 if create else 200)
                return {"id": user.id, "temporary_password": secret}
        except IntegrityError as error:
            if action in ("create", "edit"):
                with self.db.begin():
                    if self.db.scalar(select(User.id).where(
                        User.phone_number == person.phone, User.id != (uid or -1)
                    )):
                        raise Conflict("Số điện thoại đã tồn tại.") from error
            raise
