# Mẫu triển khai lên VPS

## Sao lưu hằng ngày trên Windows

Task Scheduler chạy `Vision LMS Daily Backup` lúc 02:00 theo giờ máy, chạy bù khi có thể và sau đăng nhập 3 phút. Chạy trong phiên người dùng, thử lại sau 30 phút tối đa 12 lần khi lỗi. Chỉ lưu vào D:/vision-education-lms-backups/Daily. Cần Internet và quyền đọc khóa SSH hiện nằm trên ổ G: để kết nối VPS. Xem backup.log cạnh chương trình để kiểm tra trạng thái local-only.

Bản cài nằm trong `%LOCALAPPDATA%\VisionLMS\Backup`, gồm bản chép daily_backup.py và backup_lms.py, môi trường Python 3.14 với cryptography 50.0.2 và settings.json chứa host, identity, key, local. Bỏ trường cloud để tắt ghi lên thư mục đồng bộ. Thay đổi trong repo không tự cập nhật bản cài. Mỗi ngày có tối đa một mốc khôi phục. Giữ 7 ngày sao lưu thành công gần nhất, giữ cả thư mục blocks và các tệp .snapshot. Không xóa thủ công từng khối vì nhiều ngày có thể dùng chung. MySQL dùng một lần mysqldump nhất quán, danh sách và nội dung tệp được đối chiếu trước và sau. Không bao gồm máy chủ, cấu hình bí mật hay mã nguồn.

Giữ bản dự phòng của khóa daily-v1.key ở nơi an toàn ngoài máy, riêng với dữ liệu. Nếu cần phục hồi trên máy khác, chuẩn bị lại Python và hai script, cấu hình settings.json trỏ key tới khóa này, local tới thư mục chứa bản sao. Khôi phục không cần SSH. Trong PowerShell, chọn một thư mục mới riêng tư ngoài nơi đồng bộ vì kết quả đã giải mã.

```powershell
$base = "$env:LOCALAPPDATA\VisionLMS\Backup"
Get-Content "$base\backup.log" -Tail 5
Get-ScheduledTaskInfo -TaskName 'Vision LMS Daily Backup'
& "$base\venv\Scripts\python.exe" "$base\daily_backup.py" --restore "$base\restore-check"
```

Thêm `--date YYYY-MM-DD` để chọn ngày. Chỉ dùng kết quả khi có Verified restoration. Nhập database.sql vào MySQL 8.4 mới cách ly, đặt EXAM_SOURCE_STORAGE_ROOT trỏ tới thư mục exam-sources đã phục hồi, kiểm tra trước khi thay hệ thống đang chạy.

## Sao lưu từ máy ngoài VPS

`backup_lms.py` dùng Python 3.11 trở lên, `cryptography`, OpenSSH và các container Podman. Đã thử với `rt27-test` ngày 21/12/2026. Lệnh chỉ chạy một lần, không tự cài lịch hay xóa bản cũ.

Trên máy nhận, dùng thư mục riêng tư có sẵn cho đầu ra và giữ khóa Fernet ở nơi khác. Sao lưu khóa riêng biệt để vẫn khôi phục được khi mất máy. Không đưa khóa hoặc tệp dữ liệu vào Git. Với biến môi trường đã cấu hình cho QA, chạy

```powershell
python deploy/backup_lms.py --host $env:QA_HOST --identity $env:QA_SSH_KEY --key $env:QA_FERNET_KEY --output $env:QA_BACKUPS --prefix rt27-test
```

Máy nhận phải có sẵn khóa máy chủ SSH đã xác minh. Chương trình đọc DB và kho tệp qua SSH, đối chiếu hai lần dump và hai danh sách SHA-256 với nội dung tar. Chỉ đưa gói ra thư mục đích sau khi giải mã và kiểm lại. Nếu nguồn đổi trong lúc sao lưu, chạy lại lúc ít người dùng. Việc so sánh hai lần đọc không thay thế snapshot đồng thời của DB và hệ thống tệp.

Giới hạn hiện tại là 128 MiB cho tổng SQL và tar.gz trước mã hóa vì định dạng Fernet xử lý cả gói trong RAM. Vượt ngưỡng sẽ báo lỗi. Chưa xác minh chế độ `vlms-live` trên production.

Khi diễn tập, dùng hàm `verify(payload, cipher)` với nội dung tệp và `Fernet(key_bytes)`. Chỉ sau khi kiểm thành công mới giải mã ZIP, nhập `database.sql` vào MySQL trống cách ly và giải nén `exam-sources.tar.gz` vào thư mục trống với `filter="data"` trên Python hỗ trợ bộ lọc. Kiểm phiên bản Alembic, đối chiếu kích thước và SHA-256 từng tệp với DB và mở thử các trang đề. Không nhập đè DB đang phục vụ.

## Mẫu cài đặt ban đầu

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
