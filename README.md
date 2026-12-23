# Vision Education LMS

[![CI](https://github.com/vuxgiakhanh-source/vision-education-lms/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/vuxgiakhanh-source/vision-education-lms/actions/workflows/ci.yml)

Vision Education LMS là ứng dụng quản lý học tập cho trung tâm Toán khối 10–12. Hệ thống hỗ trợ xác thực phiên, lịch học theo khối và đổi ca học, lịch dạy giáo viên, cùng Phòng thi ảo (nhập đề DOCX/PDF, phát hành, giám sát, làm bài toàn màn hình, tự lưu, nộp bài và chấm điểm tự động).

Trung tâm không chia học kỳ. Tự luyện thống kê theo 7 hoặc 30 ngày. Tài liệu dùng chung theo khối, giáo viên và trợ giảng quản lý được mọi khối.

Chỉ admin vào Quản trị. Giáo viên và trợ giảng truy cập hỗ trợ tài khoản học sinh theo quyền xem và sửa trong Cài đặt. Việc chuyển điểm danh đã chốt về Chưa điểm danh có lưu nhật ký. Khi đổi mật khẩu, các phiên cũ mất hiệu lực. Cần phát hành đồng bộ web và API.

## Tình trạng dự án

| Tính năng | Hiện trạng |
| --- | --- |
| Tài khoản & Phiên | Đăng nhập bằng số điện thoại và mật khẩu (bcrypt, cô lập worker khi tải dồn, giới hạn sai mật khẩu `429`), làm mới/xoay refresh token (`POST /auth/refresh`), đổi mật khẩu và lấy hồ sơ (`GET /me`). |
| Lịch học & Lịch dạy | Học sinh xem lịch tuần đúng khối, buổi học tiếp theo, đổi ca tạm thời và đổi ca cố định (có khóa dòng MySQL chống vượt sĩ số). Giáo viên xem lịch dạy, dời và hoán đổi buổi học. |
| Phòng thi ảo (Giáo viên) | Tạo kỳ thi nháp tự lưu + khôi phục tệp nguồn, bóc đề **DOCX/PDF** (hỗ trợ MathType sang LaTeX), Kho đề, phát hành chốt danh sách, theo dõi trạng thái từng em, xem kết quả + xuất Excel (`.xlsx`/`.csv`), gia hạn, chốt bài, duyệt nộp muộn và hủy kỳ thi. Danh sách dự thi của trợ giảng giới hạn theo lớp phụ trách. |
| Phòng thi ảo (Học sinh) | Danh sách kỳ thi và lịch sử thi, vào thi toàn màn hình, làm đề DOCX (văn bản/LaTeX/ảnh) hoặc PDF (trình đọc PDF + phiếu trả lời), tự lưu 15 giây + lưu tạm trên thiết bị, chuyển thiết bị, nộp bài lấy biên nhận, xem lại bài và tác vụ chốt quá hạn `scripts.sweep_attempts`. Thống kê điểm thi dùng kết quả được công bố, không chia học kỳ. |
| Trang chủ học sinh & giáo viên | Lấy hồ sơ người dùng qua API; các khối điểm số, bài tập, tài liệu và hoạt động tổng quan đang dùng dữ liệu mẫu hoặc liên kết thử nghiệm. |

## Quy mô

Số liệu làm tròn, không gắn với người dùng cụ thể.

| Hạng mục | Quy mô |
| --- | --- |
| Mã nguồn | khoảng 34.000 dòng Python (API) và 42.000 dòng TypeScript (giao diện), 82 migration Alembic |
| Kiểm thử | khoảng 1.300 test backend (SQLite và MySQL 8.4, gồm ca tranh chấp hai yêu cầu cùng lúc), 36 test Node và các kịch bản Chrome cho phòng thi |
| Vận hành | một VPS 4 vCPU chạy API, web, Nginx, MySQL và tiến trình chốt bài trong container; vài trăm tài khoản, vài lớp mỗi khối |
| Tải đã thử | 500 học sinh giả lập vào thi, lưu và nộp cùng lúc trên môi trường tách riêng: đủ 500 biên nhận riêng biệt, không mất đáp án, P95 nộp bài khoảng 2,6 giây |

## Sự cố và ca biên đã xử lý

- **Khóa chết khi cả lớp vào cùng lúc.** Lần thử 500 học sinh đầu tiên, tín hiệu "đang online" đầu ngày gây deadlock InnoDB (309 yêu cầu lỗi) vì khóa khoảng trống trên bảng hoạt động. Đã bỏ khóa khoảng trống ở bảng đó, chỉ giữ khóa theo tài khoản; chạy lại 500 người không còn lỗi.
- **Bài thi chuyển sang máy khác.** Khi học sinh mở tiếp lượt thi trên máy thứ hai, máy cũ vẫn có thể gửi đáp án cũ đè lên. Mỗi lượt có `write_epoch`: chuyển máy tăng số này, máy cũ nhận 409 và khóa màn ngay qua luồng thời gian thực.
- **Mất mạng sau khi bấm Thu tiền hoặc Lưu.** Phiếu thu, điều chỉnh và lương dùng mã yêu cầu riêng; gửi lại cùng nội dung nhận kết quả cũ (204) thay vì ghi hai lần hay báo xung đột.

## Công nghệ

| Thành phần | Công nghệ |
| --- | --- |
| Giao diện | Next.js App Router, React, TypeScript, Tailwind CSS, Axios, KaTeX, `docx-preview`, `write-excel-file` |
| API | Python 3.14, FastAPI, Uvicorn, Pydantic |
| Dữ liệu | MySQL 8.4 LTS, SQLAlchemy, Alembic |
| Xác thực | JWT Bearer (access + rotating refresh token) và bcrypt |
| Môi trường cục bộ | Docker Compose cho MySQL 8.4 |

## Khởi động nhanh (Windows)

Nếu đã cài sẵn `.venv-314`, `frontend/node_modules`, `backend/.env`, `frontend/.env` và Docker Desktop, có thể khởi động toàn bộ (MySQL + FastAPI + sweeper chốt quá hạn + Next.js) bằng một lệnh từ thư mục gốc:

```powershell
.\start-lms.ps1              # chế độ dev, dùng khi sửa code
.\start-lms.ps1 -Production  # build rồi chạy bản production, chuyển trang mượt hơn
```

Cả hai dùng cổng 5173. Chạy lại với chế độ kia thì script tự thay frontend đang mở. Ở bản production, sửa code frontend xong phải chạy lại lệnh `-Production` mới thấy thay đổi.

## Xem giao diện

Các lệnh bên dưới dùng PowerShell trên Windows. Để chạy frontend, dùng Node.js 24 và npm. Từ thư mục gốc của repo:

```powershell
npm --prefix frontend ci
npm --prefix frontend run dev
```

| Đường dẫn | Nội dung |
| --- | --- |
| [Đăng nhập](http://localhost:5173/login) | Đăng nhập cho học sinh, giáo viên, trợ giảng và quản trị viên khi API và MySQL đang chạy. |

## Chạy API và đăng nhập

Cần Python 3.14.10 (64 bit) và Docker Compose. Mở terminal ở thư mục gốc:

```powershell
py -3.14 -m venv .venv-314
.\.venv-314\Scripts\python.exe -m pip install -r backend\requirements-dev.txt -c backend\constraints.txt

if (-not (Test-Path backend\.env)) { Copy-Item backend\.env.example backend\.env }
if (-not (Test-Path frontend\.env)) { Copy-Item frontend\.env.example frontend\.env }
```

- Trong `backend/.env`, điền các giá trị `MYSQL_*` và `SECRET_KEY` (tối thiểu 32 ký tự, ngắn hơn thì ứng dụng không khởi động). Các biến tùy chọn như `DB_POOL_SIZE`, `ENVIRONMENT`, `LOG_DIR` có giải thích trong `backend/.env.example`. Cấu hình `ALLOWED_ORIGINS=http://localhost:5173` để khớp với địa chỉ frontend ở trên.
- Trong `frontend/.env`, đặt `NEXT_PUBLIC_API_URL=http://127.0.0.1:8000`. Đổi tên biến nếu đang dùng `VITE_API_URL` từ phiên bản cũ, rồi khởi động lại frontend.

Nếu máy đã có dữ liệu trên MySQL 8.0, hãy xuất SQL từ volume `mysql_data` bằng cấu hình Compose cũ trước khi chuyển. Cấu hình 8.4 dùng volume riêng `mysql84_data`. Nhập bản sao lưu vào 8.4 và kiểm tra dữ liệu trước khi tiếp tục dùng LMS.

Với cơ sở dữ liệu phát triển mới, chạy các lệnh sau trong terminal backend:

```powershell
Set-Location backend
docker compose up -d mysql

# Sau khi MySQL sẵn sàng, áp dụng toàn bộ migration và tạo tài khoản thử.
..\.venv-314\Scripts\python.exe -m alembic upgrade head
..\.venv-314\Scripts\python.exe -m scripts.seed_users
..\.venv-314\Scripts\python.exe -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

Dùng số điện thoại và mật khẩu khởi tạo in trên terminal để đăng nhập lần đầu. [Script seed](backend/scripts/seed_users.py) tạo tài khoản thử và hồ sơ học sinh khối 12, đồng thời yêu cầu đổi mật khẩu ở lần đăng nhập đầu tiên. Mật khẩu khởi tạo được sinh ngẫu nhiên và chỉ in khi tạo tài khoản. Chạy lại seed vẫn giữ mật khẩu của tài khoản đã có.

Nếu MySQL có tài khoản trùng số điện thoại, migration sẽ dừng. Xử lý từng trường hợp trùng trước khi chạy lại `alembic upgrade head`.

### API hiện có

Tài liệu tương tác nằm tại [Swagger UI](http://127.0.0.1:8000/docs). Khi đặt `ENVIRONMENT=production`, `/docs`, `/redoc` và `/openapi.json` bị tắt.

| Nhóm endpoint | Chức năng chính |
| --- | --- |
| `POST /login`, `POST /auth/refresh`, `POST /auth/logout`, `GET /me`, `PUT /change-password` | Xác thực SĐT/mật khẩu, xoay refresh token, đăng xuất, lấy hồ sơ và đổi mật khẩu. |
| `GET /health`, `GET /health/ready` | Kiểm tra tiến trình và kết nối MySQL (`503` nếu DB chưa sẵn sàng). |
| `/student/schedule/*`, `/teacher/schedule/*`, `/teacher/sessions/*` | Lịch tuần, buổi sắp tới, đổi ca tạm/cố định, lịch dạy và dời/hoán đổi buổi. |
| `/teacher/exams/*`, `/teacher/exam-bank/*` | Nháp kỳ thi, tải/duyệt tệp DOCX/PDF, Kho đề, phát hành, giám sát, kết quả, xử lý sự cố. |
| `/student/exams/*` | Danh sách kỳ thi, vào phòng thi, tải tệp/ảnh đề, tự lưu, nộp bài, chuyển thiết bị, xem lại bài. |

`POST /login` giới hạn theo tài khoản: sai 10 lần liên tiếp thì chỉ được thử lại mỗi 60 giây (`429`, header `Retry-After`).

## Cấu trúc repo

| Thư mục | Nội dung |
| --- | --- |
| [`frontend/src/app`](frontend/src/app) | Route và layout Next.js. Trợ giảng dùng khu vực giáo viên và các màn quản trị được cấp quyền. |
| [`frontend/src/features`](frontend/src/features) | Các khu vực `auth`, `student`, `teacher`, `admin` và biểu mẫu điểm dùng chung `score-forms`. |
| [`frontend/src/components`](frontend/src/components) và [`lib`](frontend/src/lib) | Giao diện dùng chung, tiện ích HTTP, kết nối và định dạng dữ liệu. |
| [`backend/app/modules`](backend/app/modules) | Nghiệp vụ chia theo chức năng và vai trò. Router xử lý HTTP, service điều phối nghiệp vụ và repository truy vấn dữ liệu. |
| [`backend/app/core`](backend/app/core) và [`database`](backend/app/database) | Xác thực, nhật ký, SSE, đo hiệu năng và vòng đời kết nối DB. |
| [`backend/app/models`](backend/app/models) | Model SQLAlchemy cho tài khoản, học sinh, lớp/buổi học, điểm danh, đề thi và lượt thi. |
| [`backend/alembic/versions`](backend/alembic/versions) | Lịch sử migration cơ sở dữ liệu. |
| [`backend/tests`](backend/tests) và [`frontend/tests`](frontend/tests) | Kiểm thử API, MySQL, cấu trúc module, giao diện và phòng thi trên trình duyệt. |
| [`deploy`](deploy) | Mẫu Nginx, systemd, sao lưu, báo cáo vận hành và giữ phiên bản triển khai. |

## Kiểm thử backend

Mặc định `pytest` chỉ chạy test SQLite. Các test MySQL (tranh chấp, khóa dòng, luồng thi) bị ẩn sau `SCHEDULE_MYSQL_TESTS=1` và **chỉ được chạy trên DB có chữ `test` trong tên**, vì chúng ghi và xóa dữ liệu. `conftest.py` từ chối chạy nếu trỏ vào DB dev.

```powershell
Set-Location backend
..\.venv-314\Scripts\python.exe -m pytest

# Một lần: tạo DB test riêng trong container MySQL (thay <MYSQL_USER> bằng giá trị trong backend/.env)
docker exec -it lms_mysql mysql -uroot -p -e "CREATE DATABASE IF NOT EXISTS vision_education_lms_test; GRANT ALL ON vision_education_lms_test.* TO '<MYSQL_USER>'@'%';"
$env:MYSQL_DATABASE = "vision_education_lms_test"
..\.venv-314\Scripts\python.exe -m alembic upgrade head
Remove-Item Env:MYSQL_DATABASE

# Mỗi lần chạy đủ bộ test, gồm cả ca MySQL
$env:LMS_TEST_MYSQL_DATABASE = "vision_education_lms_test"; $env:SCHEDULE_MYSQL_TESTS = "1"
..\.venv-314\Scripts\python.exe -m pytest
```

Hai ca phòng thi PDF trên Chrome cần Next chạy ở http://localhost:5173 với API trỏ tới http://localhost:8000, Playwright có thể được Node nạp và cổng 33921 còn trống. Chạy sau khi thiết lập MySQL test như trên. Trong terminal test riêng, cho phép cả origin của kiểm thử API và của Next.

```powershell
$env:ALLOWED_ORIGINS = "http://localhost:3000,http://localhost:5173"
$env:EXAM_BROWSER_TEST = "1"
$env:BROWSER_CHANNEL = "chrome"
..\.venv-314\Scripts\python.exe -m pytest tests/test_exam_room_flow_mysql.py -k mobile_pdf_lobby_browser
```

Workflow [CI](.github/workflows/ci.yml) chạy cùng bộ test này với MySQL 8.4, cộng `alembic check`, lint, typecheck và build frontend.

### Cập nhật thư viện backend

Phiên bản được ghim trong `requirements.txt`, còn `constraints.txt` giữ toàn bộ thư viện gián tiếp. Khi nâng cấp có chủ đích: đổi số trong `requirements.txt`, cài lại, chạy đủ test, rồi sinh lại `constraints.txt` bằng `pip freeze`.

## Kiểm tra frontend

Từ thư mục gốc:

```powershell
npm --prefix frontend run lint
npx --prefix frontend tsc --noEmit
npm --prefix frontend run build   # cần NEXT_PUBLIC_API_URL, thiếu thì build dừng với thông báo rõ
```

Xem [hồ sơ dự án](PROJECT_CONTEXT.md) để biết nghiệp vụ đã chốt và [roadmap](PROJECT_ROADMAP.md) để theo dõi phạm vi phát triển. Dự án dùng [giấy phép MIT](LICENSE).
