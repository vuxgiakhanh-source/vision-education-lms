# Mẫu triển khai lên VPS

**Trạng thái: mẫu viết theo kế hoạch, chưa chạy thử trên VPS thật.** Kiểm từng bước và đo lại ở mốc M3 trước khi tin vào các con số.

Kiến trúc: Nginx (443) → Next.js `127.0.0.1:5173` và FastAPI `127.0.0.1:8000`; MySQL chỉ nghe `127.0.0.1`.

| File | Việc |
| --- | --- |
| `nginx/lms.conf` | Proxy `/api/` tới FastAPI, trang web tới Next, thư mục `internal` để Nginx tự gửi tệp đề |
| `systemd/lms-api.service` | Chạy uvicorn nhiều worker, tự khởi động lại |
| `systemd/lms-web.service` | Chạy `npm run start` |

Mẫu API cho máy Linux 4 vCPU dùng chung 3 suất đăng nhập giữa các worker qua khóa file trong `RuntimeDirectory`. Khi chạy bằng Docker, đặt `LMS_LOGIN_SLOT_DIR` trỏ tới thư mục cục bộ riêng mà các worker cùng có quyền ghi. Bỏ biến này để chỉ giới hạn theo từng worker. Khi đóng gói backend, giữ cả font và giấy phép DejaVu Sans trong module báo cáo lớp.

API và sweeper phải dùng cùng `EXAM_SOURCE_STORAGE_ROOT` trên cùng vùng lưu trữ. Với Podman, gắn `-v vlms-live-files:/data/exam-sources:z` vào cả hai container và đặt `EXAM_SOURCE_STORAGE_ROOT=/data/exam-sources`. Cả hai cần quyền ghi vào thư mục con `.changes`. Giữ mount chỉ đọc trên Nginx. Trước khi chuyển lưu lượng, kiểm tra từ hai container rằng thư mục `.changes` cùng device và inode, sau đó thử cho một lượt thi quá hạn và quan sát tín hiệu SSE từ API.

Khi nghiệm thu realtime trên môi trường thử, chạy sweeper thường trú với `python -m scripts.sweep_attempts --loop 0.25`. Đo từ hết ân hạn nộp bài đến khi dữ liệu xuất hiện. Ân hạn nộp bài vẫn là 30 giây. Đo tải DB và độ trễ thực tế trước khi áp dụng tần suất quét này trên hệ thống thật.

Thứ tự gợi ý:

1. Tạo user `lms`, chép mã vào `/opt/lms`, `python -m venv .venv`, rồi `pip install -r backend/requirements.txt -c backend/constraints.txt`.
2. `backend/.env`: đặt `ENVIRONMENT=production`, `ALLOWED_ORIGINS=https://<tên miền>`, mật khẩu MySQL mạnh, `SECRET_KEY` mới (`openssl rand -hex 32`).
3. `alembic upgrade head` trong `backend/`.
4. `frontend/.env`: `NEXT_PUBLIC_API_URL=https://<tên miền>/api`, rồi `npm ci && npm run build` (thiếu biến này build sẽ dừng).
5. Chép hai file systemd, `systemctl enable --now lms-api lms-web`.
6. Chép `nginx/lms.conf`, `certbot` lấy chứng chỉ, `nginx -t` rồi `systemctl reload nginx`.
7. Kiểm: `curl https://<tên miền>/api/health/ready`, mở `/docs` phải ra 404.
8. Đặt `MYSQL_BUFFER_POOL_SIZE`, `MYSQL_MAX_CONNECTIONS` theo RAM của VPS (xem `backend/docker-compose.yml`) nếu MySQL chạy bằng Docker.
