# Hướng dẫn vận hành

- [Phát hành](#phát-hành) và [quay lại bản trước](#quay-lại-bản-trước)
- [Truy vết sự cố](#truy-vết-sự-cố)
- [Sao lưu hằng ngày](#sao-lưu-hằng-ngày-trên-vps-và-tải-bù-về-windows)
- [Cài đặt lần đầu trên máy chủ mới](#mẫu-cài-đặt-ban-đầu)

## Phát hành

Cần khóa SSH của VPS, commit đã nằm trên `main` và CI đã xanh. Số bản tăng dần, ví dụ `68`.

1. **Đóng gói và dựng ảnh.** Hệ thống đang chạy không bị ảnh hưởng.

   ```bash
   SSH_HOST=<user@host> SSH_KEY=<đường dẫn khóa> deploy/release/package.sh 68
   ```

2. **Chuyển sang bản mới.** Chạy trên VPS, tại `~/vision-lms-live`, với đúng mã commit vừa in ra.

   ```bash
   EXPECTED_COMMIT=<sha> bash releases/rt68/release.sh 68
   ```

`release.sh` dừng ngay từ đầu nếu có người đang làm bài, có người dùng trong 2 phút qua hoặc bản mới đổi cấu trúc cơ sở dữ liệu. Với trường hợp cuối, kiểm tra mã cũ còn chạy được trên cấu trúc mới rồi thêm `ALLOW_MIGRATION=1`. Sau đó nó sao lưu MySQL và kho tệp vào `backups/pre-rt68-*`, đổi container, mở 22 trang, kiểm API và quyền truy cập. Hỏng ở bước nào, nó tự đưa bản trước chạy lại.

Hai ảnh dựng từ đầu theo [backend/Containerfile](../backend/Containerfile) và [frontend/Containerfile](../frontend/Containerfile). [smoke.sh](release/smoke.sh) bật thử hai ảnh từ cơ sở dữ liệu trống, CI chạy nó với mỗi thay đổi.

### Quay lại bản trước

Dùng khi lỗi chỉ lộ ra sau khi phát hành xong. Container của bản trước còn giữ với đuôi `-pre-rt68`. Cách này giữ nguyên dữ liệu mới nhập. Khi bản đó có đổi cấu trúc cơ sở dữ liệu, xác nhận mã cũ tương thích trước.

```bash
cd ~/vision-lms-live
podman stop vlms-live-sweeper vlms-live-api vlms-live-web
for r in api sweeper web; do podman rename vlms-live-$r vlms-live-$r-failed-rt68; podman rename vlms-live-$r-pre-rt68 vlms-live-$r; done
podman start vlms-live-api vlms-live-sweeper vlms-live-web
podman exec vlms-live-nginx nginx -s reload
curl -fsS https://<tên miền>/api/health/ready
```

## Admin mất điện thoại xác thực hai lớp

Đăng nhập bằng một mã khôi phục, vào Bảo mật để tắt rồi bật lại. Nếu mất cả mã khôi phục, chạy trên VPS:

```bash
podman exec -it vlms-live-api python -m scripts.disable_admin_2fa
```

Mã bí mật được mã hóa theo `SECRET_KEY`. Đổi `SECRET_KEY` thì admin phải tắt bằng lệnh trên và bật lại.

## Dọn lịch sử trong Sweeper

Khi chạy liên tục, Sweeper kiểm tra mỗi giờ, mỗi lần tối đa 500 dòng mỗi bảng. Nếu đầy lô, lần sau chạy sau một phút. Chế độ chạy một lần kiểm tra một lô. Phiên ghi nhớ được dọn sau khi hết hạn hơn 24 giờ. Token bị thu hồi nhưng chưa hết hạn vẫn được giữ để phát hiện việc dùng lại.

Mặc định giữ toàn bộ nhật ký quản trị. Chỉ đặt biến môi trường <code>AUDIT_RETENTION_DAYS</code> của Sweeper thành số ngày dương khi đã thống nhất chính sách lưu giữ và có bản sao cần thiết. Đặt 0 để tắt dọn nhật ký. Khởi động lại Sweeper khi thay đổi cấu hình.

## Vision live trên Podman

**Từ rt53**, MySQL sử dụng volume `vlms-live-db-rt53`. API, Sweeper và Nginx cùng sử dụng `vlms-live-files-rt53` tại `/data/exam-sources`. Nginx chỉ đọc. Hai volume trước rt53 chứa dữ liệu thử và đang tách khỏi dịch vụ. Kiểm tra tên mount của hệ thống đang chạy trước mỗi lần chuyển phiên bản.

Khi quay lại mã rt50–rt52, tạo lại container API và Sweeper theo image đã giữ với volume tệp **đang phục vụ**, dùng DB hiện hành và xác nhận schema tương thích. Khởi động trực tiếp các container dự phòng trước rt53 sẽ nối nhầm kho tệp cũ. Không khởi động DB hoặc Nginx trước rt53 trong quy trình quay lại mã. Phục hồi dữ liệu từ backup là thao tác riêng. Kiểm tra trên môi trường cách ly trước khi cho người dùng truy cập.

Trên VPS, tài khoản chạy Podman giữ danh sách phiên bản tại `~/vision-lms-live/ops/versions.json`. Mỗi bản gồm ID container, tag và ID image của web, API và Sweeper. Bản hiện hành và ba bản trước có thể dùng chung thành phần. Danh sách này không thay thế sao lưu DB hay kiểm tra tương thích migration.

1. `release.sh` giữ khóa `attendance-release.lock` trong lúc chuyển. Nó dùng thư mục `releases/rtN`, tag `localhost/vlms-live-web:rtN` và `localhost/vlms-live-api:rtN`, đổi tên container được thay thành `vlms-live-<vai trò>-pre-rtN`. Bộ dọn nhận diện theo đúng các tên này.
2. Sau khi thả khóa, chạy `systemctl --user start vision-retention.service` để xử lý ngay. Timer cùng tên tự kiểm tra mỗi phút nếu deploy thủ công. Trước lần deploy kế tiếp cần thấy phiên bản vừa chạy trong danh sách. Nếu bỏ qua một lần chuyển phiên bản, rollback thủ công hay tên không khớp, kiểm tra lại danh sách trước khi tiếp tục. Không tạo lại danh sách bằng tùy chọn bootstrap dành riêng cho rt52.
3. Từ thư mục live, chạy `python3 ops/release_retention.py` để xem trước. Xem kết quả tại `logs/retention.log` và `systemctl --user status vision-retention.timer vision-retention.service`. Khi cần tạm dừng tự dọn, dùng `systemctl --user stop vision-retention.timer` và đợi service kết thúc.

Bộ dọn kiểm tra 5 container, BUILD_ID trang đăng nhập, API ready, phản hồi 401 của luồng Admin khi chưa đăng nhập và image dự phòng. Khi còn lượt thi hoặc tự luyện đang làm, lần dọn được hoãn. Chỉ xóa container đã dừng theo ID, tag đã nhận diện và đầu vào build hết hạn trong releases (frontend, backend và các gói tar theo quy ước). Giữ log, script, bản sao lưu, volume và các image còn phụ thuộc. Không dùng prune toàn máy.

## Truy vết sự cố

- Sao chép mã trong Nhật ký Admin hoặc header `X-Request-ID` của phản hồi. Với API đã cập nhật, tìm `trace=<mã>` trong log Podman của API. Mỗi lần thử lại nhận mã riêng. Bản ghi cũ không có mã. Chỉ quản trị viên chính được xem IP và chi tiết thay đổi. Việc xuất Excel ghi nhận yêu cầu của trình duyệt sau khi tạo nội dung, không xác nhận tệp được lưu trên máy.
- Log HTTP dùng mẫu route, kết quả, thời lượng, mã tài khoản đã xác thực nếu có. Các lần tự lưu nhanh và kiểm tra sức khỏe thành công được tính vào thống kê. Nhật ký thao tác thông thường được ghi bằng phiên DB riêng sau khi xử lý, có thể thiếu khi DB lỗi. Tra log lỗi ghi nhật ký khi điều tra. Lịch sử điểm và sự kiện phòng thi vẫn nằm ở bảng nghiệp vụ riêng.
- Lỗi trình duyệt sau khi đăng nhập chỉ gửi nhóm màn hình và loại lỗi, tối đa một lần mỗi phút cho từng loại trên mỗi trang và mỗi tài khoản trên từng worker. Nếu chưa đăng nhập hoặc mất mạng, kiểm tra console ngay trên thiết bị. Không gửi lại báo cáo lỗi thất bại.
- Khi phát hành, đưa định dạng `vision_safe` từ mẫu Nginx vào cấu hình đang phục vụ, kiểm tra bằng `nginx -t` trước khi reload. Kiểm tra cả proxy phía ngoài nếu có. Log lỗi của proxy và dữ liệu nhạy cảm trong nhật ký quản trị cần hạn chế quyền đọc. Không sao chép nguyên log ra kênh công khai.

## Sao lưu hằng ngày trên VPS và tải bù về Windows

VPS tự chụp MySQL và kho đề lúc 02:00 giờ Việt Nam, kể cả khi máy Windows tắt. Timer systemd có Persistent, thử lại mỗi 15 phút khi dịch vụ lỗi. Nếu VPS ngừng hoạt động qua nhiều ngày, chỉ có thể chụp trạng thái khi chạy lại. Không thể tạo lại dữ liệu các ngày đã mất.

Bản cài VPS dùng Python 3 và cryptography. Đặt daily_backup.py, backup_lms.py, vps_daily.py và backup_pull_only.py tại `~/vision-lms-live/ops/daily/`. Kho riêng `~/vision-lms-live/backups/daily/` cần quyền 700. Tạo khóa Fernet riêng một lần tại `~/.config/vision-lms/daily-vps.key` với quyền 600. Không thay khóa khi còn bản lưu. Đặt hai tệp systemd/vision-daily.* ở `~/.config/systemd/user/`, bật linger cho tài khoản chạy Podman. Kiểm tra bằng các lệnh sau.

```bash
systemctl --user daemon-reload
systemctl --user start vision-daily.service
systemctl --user enable --now vision-daily.timer
systemctl --user list-timers vision-daily.timer
systemctl --user show vision-daily.service -p Result -p ExecMainStatus
```

Windows đặt `"pull_vps": true` trong settings.json. Chương trình tải các ngày còn thiếu trong 7 mốc gần nhất, kiểm tra SHA-256 và mã hóa lại bằng khóa Windows. Giữ nguyên bản trên ổ D nếu đã có mốc cùng ngày. Để lấy lại dữ liệu khi ổ D hỏng, trỏ local đến thư mục mới có sẵn và chạy lại tác vụ khi VPS còn bản lưu. Hai nơi tự giữ 7 ngày thành công gần nhất, độc lập với bản sao thủ công.

Task Scheduler chạy `Vision LMS Daily Backup` lúc 02:10 giờ Việt Nam, chạy bù khi có thể và sau đăng nhập 3 phút. Chạy trong phiên người dùng, thử lại sau 30 phút tối đa 12 lần khi lỗi. Chỉ lưu vào D:/vision-education-lms-backups/Daily. Cần Internet và khóa SSH riêng cho sao lưu (`identity` trong settings.json). Trên VPS, dòng khóa này trong `~/.ssh/authorized_keys` bắt đầu bằng `restrict,command="python3 -B vision-lms-live/ops/daily/backup_pull_only.py"`, nên chỉ đọc được bản sao lưu đã mã hóa, không mở được shell. Khóa quản trị không dùng cho tác vụ này. Xem backup.log cạnh chương trình để kiểm tra trạng thái local-only.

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
