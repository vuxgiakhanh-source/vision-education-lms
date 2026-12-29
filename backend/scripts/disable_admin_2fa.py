"""Lối thoát khẩn cấp khi admin mất cả điện thoại lẫn mã khôi phục. Chạy tay trên máy chủ."""
from sqlalchemy import delete, select

from app.core.activity import record
from app.core.config import settings
from app.core.enums.user_role import UserRole
from app.database.database import SessionLocal
from app.models.auth_session import AdminTotp
from app.models.user import User


def main():
    print(f"Máy chủ {settings.mysql_host} · DB {settings.mysql_database}")
    if input("Gõ TAT để tắt xác thực hai lớp của admin: ").strip() != "TAT":
        raise SystemExit("Đã hủy.")
    with SessionLocal.begin() as db:
        admins = db.scalars(select(User.id).where(User.role == UserRole.ADMIN)).all()
        removed = db.execute(delete(AdminTotp).where(AdminTotp.user_id.in_(admins))).rowcount
        for uid in admins if removed else ():
            record(db, uid, "admin", "Tài khoản", "Tắt xác thực hai lớp từ máy chủ", f"#{uid}", 200, None)
    print("Đã tắt." if removed else "Xác thực hai lớp chưa bật.")


if __name__ == "__main__":
    main()
