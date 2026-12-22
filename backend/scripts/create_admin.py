"""Create the single owner account. Run manually against the intended database after migration."""
import re
from getpass import getpass

from sqlalchemy import select

from app.core.config import settings
from app.core.enums.user_role import UserRole
from app.core.security import hash_password, validate_new_password_length
from app.database.database import SessionLocal
from app.models.admin import AdminSettings
from app.models.user import User
from app.modules.admin.repository import record


def main():
    print(f"Máy chủ {settings.mysql_host} · DB {settings.mysql_database}")
    name = input("Tên chủ hệ thống: ").strip()
    phone = input("Số điện thoại: ").strip()
    if not 1 <= len(name) <= 150 or not re.fullmatch("0[0-9]{9}", phone):
        raise SystemExit("Tên hoặc số điện thoại không hợp lệ.")
    password = getpass("Mật khẩu: ")
    if not password.strip() or password != getpass("Nhập lại mật khẩu: "):
        raise SystemExit("Mật khẩu không khớp.")
    validate_new_password_length(password)
    digest = hash_password(password)
    with SessionLocal.begin() as db:
        if not db.get(AdminSettings, 1, with_for_update=True):
            raise SystemExit("Cần nâng cấp cơ sở dữ liệu.")
        if db.scalar(select(User.id).where((User.role == UserRole.ADMIN) | (User.phone_number == phone))):
            raise SystemExit("Đã có Super Admin hoặc số điện thoại đã được sử dụng.")
        user = User(full_name=name, phone_number=phone, role=UserRole.ADMIN, hashed_password=digest,
                    is_active=True, must_change_password=False)
        db.add(user)
        db.flush()
        record(db, user.id, "admin", "Tài khoản", "Khởi tạo Super Admin", f"#{user.id}", 201, None)
    print("Đã tạo tài khoản quản trị.")


if __name__ == "__main__":
    main()
