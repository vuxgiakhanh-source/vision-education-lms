# Vision Education LMS

[![CI](https://github.com/vuxgiakhanh-source/vision-education-lms/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/vuxgiakhanh-source/vision-education-lms/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

Hệ thống quản lý học tập cho trung tâm Toán khối 10–12: lớp học, lịch dạy, điểm danh, phòng thi trực tuyến, học phí, lương trợ giảng và tài liệu.

[Tính năng](#tính-năng) · [Công nghệ](#công-nghệ) · [Chạy trên máy](#chạy-trên-máy) · [Kiểm thử](#kiểm-thử) · [Cấu trúc repo](#cấu-trúc-repo) · [Phát hành](#phát-hành) · [Tài liệu](#tài-liệu)

## Tính năng

| Vai trò | Làm được gì |
| --- | --- |
| **Quản trị viên** | Tạo, khóa, đặt lại mật khẩu mọi tài khoản. Xem người đang online, tình trạng máy chủ và nhật ký thao tác. Cấu hình hệ thống và chế độ bảo trì. |
| **Giáo viên** | Quản lý lớp, giáo trình, lịch dạy (dời, tráo, cho nghỉ, thêm buổi), điểm danh, học sinh (nhập từ Excel), tài liệu, báo cáo lớp, học phí, lương trợ giảng và lưu trữ. Tạo đề từ Word, PDF hoặc ngân hàng câu hỏi, giao thi, giám sát, chấm lại và công bố điểm. |
| **Trợ giảng** | Dùng chung khu giáo viên trong phạm vi lớp được phân công, nhận và đổi ca dạy. Không xem được phần tài chính. |
| **Học sinh** | Xem lịch và đổi ca học, làm bài thi, xem lại bài, tự luyện, tải tài liệu, nhận thông báo. |

Phòng thi trực tuyến gồm ba dạng câu của đề tốt nghiệp THPT: trắc nghiệm, đúng/sai và trả lời ngắn. Bài làm tự lưu và giữ tạm trên thiết bị khi mất mạng. Học sinh có thể chuyển sang máy khác giữa chừng. Hết giờ, máy chủ tự chốt bài, học sinh nhận biên nhận sau khi nộp.

### Vài vấn đề kỹ thuật đã giải

- **500 người vào thi cùng lúc.** Lần thử đầu gây deadlock InnoDB (309 yêu cầu lỗi) do khóa khoảng trống trên bảng hoạt động. Sau khi chỉ còn khóa theo tài khoản, 500 học sinh giả lập vào thi, lưu và nộp đồng thời trên môi trường tách riêng: đủ 500 biên nhận, không mất đáp án, P95 nộp bài khoảng 2,6 giây.
- **Hai máy cùng làm một bài.** Mỗi lượt thi có `write_epoch`. Chuyển máy làm tăng số này, máy cũ nhận 409 và khóa màn ngay, nên đáp án cũ không ghi đè đáp án mới.
- **Mất mạng ngay sau khi bấm Thu tiền.** Mỗi thao tác tiền có mã yêu cầu riêng. Gửi lại cùng nội dung sẽ nhận kết quả cũ thay vì ghi hai lần.

## Công nghệ

| Thành phần | Công nghệ |
| --- | --- |
| Giao diện | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4 |
| API | Python 3.14, FastAPI, SQLAlchemy 2, Alembic, Pydantic |
| Dữ liệu | MySQL 8.4 |
| Đọc và xem đề | pdfminer, pypdfium2, LibreOffice, KaTeX |
| Xác thực | JWT ngắn hạn, refresh token xoay vòng trong cookie `httpOnly`, bcrypt |
| Cập nhật tức thì | Server-Sent Events |
| Vận hành | Podman trên một VPS, Nginx, systemd, sao lưu mã hóa hằng ngày |

## Chạy trên máy

Cần Python 3.14, Node.js 24 và Docker. Các lệnh dưới đây dùng PowerShell trên Windows, chạy từ thư mục gốc.

**1. Cài đặt**

```powershell
py -3.14 -m venv .venv-314
.\.venv-314\Scripts\python.exe -m pip install -r backend\requirements-dev.txt -c backend\constraints.txt
npm --prefix frontend ci
Copy-Item backend\.env.example backend\.env
Copy-Item frontend\.env.example frontend\.env
```

**2. Cấu hình.** Điền các biến sau. Những biến tùy chọn được giải thích ngay trong tệp mẫu.

| Tệp | Biến | Giá trị |
| --- | --- | --- |
| `backend/.env` | `MYSQL_*` | Tài khoản và tên cơ sở dữ liệu |
| `backend/.env` | `SECRET_KEY` | Chuỗi ngẫu nhiên từ 32 ký tự, ngắn hơn thì API không khởi động |
| `backend/.env` | `ALLOWED_ORIGINS` | `http://localhost:5173` |
| `frontend/.env` | `NEXT_PUBLIC_API_URL` | `http://127.0.0.1:8000` |

**3. Tạo cơ sở dữ liệu và tài khoản quản trị**

```powershell
Set-Location backend
docker compose up -d mysql
..\.venv-314\Scripts\python.exe -m alembic upgrade head
..\.venv-314\Scripts\python.exe -m scripts.create_admin
Set-Location ..
```

**4. Khởi động** MySQL, API, tiến trình chốt bài thi quá hạn và giao diện bằng một lệnh:

```powershell
.\start-lms.ps1              # chế độ dev, tự nạp lại khi sửa code
.\start-lms.ps1 -Production  # build rồi chạy bản production
```

Mở [localhost:5173](http://localhost:5173/login) và đăng nhập bằng tài khoản quản trị vừa tạo, sau đó tạo tài khoản giáo viên. Tài liệu API nằm ở [127.0.0.1:8000/docs](http://127.0.0.1:8000/docs), chỉ mở khi không chạy `ENVIRONMENT=production`.

## Kiểm thử

```powershell
# Backend, SQLite trong bộ nhớ
Set-Location backend
..\.venv-314\Scripts\python.exe -m pytest

# Frontend
Set-Location ..\frontend
npm run lint
npx tsc --noEmit
node --test tests/*.test.cjs
npm run build
```

Các ca tranh chấp và khóa dòng cần MySQL thật. Chúng ghi và xóa dữ liệu nên chỉ chạy trên cơ sở dữ liệu có chữ `test` trong tên, `conftest.py` từ chối mọi tên khác.

```powershell
Set-Location backend
docker exec -it lms_mysql mysql -uroot -p -e "CREATE DATABASE IF NOT EXISTS vision_education_lms_test; GRANT ALL ON vision_education_lms_test.* TO '<MYSQL_USER>'@'%';"
$env:MYSQL_DATABASE = "vision_education_lms_test"
$env:LMS_TEST_MYSQL_DATABASE = "vision_education_lms_test"
$env:SCHEDULE_MYSQL_TESTS = "1"
..\.venv-314\Scripts\python.exe -m alembic upgrade head
..\.venv-314\Scripts\python.exe -m pytest
Remove-Item Env:MYSQL_DATABASE, Env:LMS_TEST_MYSQL_DATABASE, Env:SCHEDULE_MYSQL_TESTS
```

### CI

[Workflow CI](.github/workflows/ci.yml) chạy với mỗi lần đẩy lên `main`, mỗi pull request và mỗi sáng thứ Hai.

| Công việc | Kiểm gì |
| --- | --- |
| `backend 1/4` đến `4/4` | Áp migration lên MySQL trống, đối chiếu model với migration, toàn bộ pytest chia bốn phần chạy song song |
| `browser` | Thi đề PDF trên Chrome cảm ứng với API và MySQL thật |
| `frontend` | ESLint, test Node, TypeScript và build |
| `images` | Dựng hai ảnh container sẽ chạy trên VPS, bật từ cơ sở dữ liệu trống rồi gọi thử |
| `audit` | Lỗi cú pháp, import thừa, lỗ hổng đã công bố trong thư viện |
| `secrets` | Dò mật khẩu và khóa trong toàn bộ lịch sử Git |
| `deploy` | Test công cụ sao lưu, dọn bản cũ và cú pháp kịch bản phát hành |

[Dependabot](.github/dependabot.yml) mở pull request nâng thư viện vào thứ Hai hằng tuần. Khi nâng thư viện Python bằng tay, đổi số trong `requirements.txt`, chạy đủ test rồi sinh lại `constraints.txt` bằng `pip freeze`.

## Cấu trúc repo

```text
backend/
  app/
    core/        Cấu hình, xác thực, nhật ký, luồng thời gian thực
    database/    Kết nối và phiên làm việc với MySQL
    models/      Bảng dữ liệu, chia tệp theo nghiệp vụ
    modules/     Nghiệp vụ, chia theo chức năng rồi theo vai trò
  alembic/       Lịch sử thay đổi cơ sở dữ liệu
  scripts/       Tạo quản trị viên, chốt bài quá hạn, dọn tệp đề
  tests/
frontend/
  src/
    app/         Đường dẫn và layout của Next.js
    features/    Màn hình theo vai trò: auth, student, teacher, admin
    components/  Giao diện dùng chung
    lib/         Hàm dùng chung: gọi API, ngày giờ, xuất Excel
  tests/
deploy/          Phát hành, sao lưu, Nginx, systemd
docs/            Thiết kế và kế hoạch
```

Mỗi module backend dùng cùng một bộ tệp. `router.py` nhận và trả HTTP, `service.py` giữ quy tắc nghiệp vụ và không biết tới FastAPI, `repository.py` truy vấn dữ liệu, `schemas.py` và `exceptions.py` khai báo kiểu và lỗi. [Test kiến trúc](backend/tests/test_architecture.py) giữ các ranh giới này.

## Phát hành

Hệ thống chạy bằng ba container (API, tiến trình chốt bài, web) sau Nginx. Chỉ commit đã có trên `main` mới phát hành được.

```bash
SSH_HOST=<user@host> SSH_KEY=<đường dẫn khóa> deploy/release/package.sh <số bản>   # đóng gói, dựng ảnh trên VPS
EXPECTED_COMMIT=<sha> bash releases/rt<số bản>/release.sh <số bản>                  # chạy trên VPS
```

Kịch bản dừng nếu đang có người làm bài hoặc vừa có người dùng. Sau đó nó sao lưu dữ liệu, đổi container, tự kiểm và tự quay lại bản trước khi có bước nào hỏng. Chi tiết, cách sao lưu và phục hồi nằm trong [hướng dẫn vận hành](deploy/README.md).

## Tài liệu

- [Thiết kế tổng thể](docs/design/architecture.md) và [thiết kế dữ liệu](docs/design/database.md)
- Phòng thi: [thiết kế](docs/design/exam-room.md), [xử lý đồng thời](docs/design/exam-room-concurrency.md), [nhập đề](docs/design/exam-room-import.md), [công thức](docs/design/exam-room-formulas.md)
- [Hướng phát triển](docs/PROJECT_ROADMAP.md)

Phát hành theo [giấy phép MIT](LICENSE).
