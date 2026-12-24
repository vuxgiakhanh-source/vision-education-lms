<h1 align="center">
  <a href="docs/images/student-workspace.webp"><img src="docs/images/front.webp" width="100%" alt="Vision Education LMS · Quản lý lớp học và thi Toán trực tuyến cho khối 10–12"></a>
</h1>

<p align="center">
  <a href="https://github.com/vuxgiakhanh-source/vision-education-lms/actions/workflows/ci.yml"><img src="https://github.com/vuxgiakhanh-source/vision-education-lms/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <a href="#công-nghệ"><img src="https://img.shields.io/badge/Next.js-16-172554" alt="Next.js 16"></a>
  <a href="#công-nghệ"><img src="https://img.shields.io/badge/FastAPI-Python_3.14-00786f" alt="FastAPI · Python 3.14"></a>
  <a href="#dữ-liệu"><img src="https://img.shields.io/badge/MySQL-8.4-1d4ed8" alt="MySQL 8.4"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-334155" alt="Giấy phép MIT"></a>
</p>

<p align="center">
  <a href="docs/USER_GUIDE.md"><b>Hướng dẫn sử dụng</b></a>　·　
  <a href="#thi-thử"><b>Thi thử</b></a>　·　
  <a href="#giao-diện">Giao diện</a>　·　
  <a href="#phòng-thi">Phòng thi</a>　·　
  <a href="#kiến-trúc">Kiến trúc</a>　·　
  <a href="#hiệu-năng">Hiệu năng</a>　·　
  <a href="#chạy-trên-máy"><b>Cài đặt</b></a>　·　
  <a href="#tài-liệu">Tài liệu</a>
</p>

**Vision Education LMS** là hệ thống quản lý trung tâm Toán lớp 10–12. Giáo viên xếp lịch, điểm danh, giao đề và đối chiếu học phí theo từng buổi. Học sinh theo dõi lịch học, làm bài và xem lại những chủ đề cần ôn ngay trên điện thoại.

## Thi thử

**[Tải bản demo HTML](https://github.com/vuxgiakhanh-source/vision-education-lms/raw/refs/heads/main/docs/demo/index.html)** · [Xem mã nguồn](docs/demo/index.html) · [Xem giao diện đầy đủ](docs/images/student-workspace.webp)

Mở tệp bằng trình duyệt, làm ba câu về ứng dụng đạo hàm rồi nộp bài để xem lời giải. Demo chạy ngoại tuyến, dùng dữ liệu mẫu và chỉ đếm số câu đúng. Bài thi chính thức được chấm trên máy chủ.

## Quy mô dự án

![4 vai trò, 13 module backend, 55 bảng được khai báo và 82 tệp migration](docs/images/scale.webp)

<sub>Thống kê tại <a href="https://github.com/vuxgiakhanh-source/vision-education-lms/commit/a1f5da1">a1f5da1</a> theo thư mục trong <a href="backend/app/modules">modules</a>, khai báo bảng trong <a href="backend/app/models">models</a> và tệp Python trong <a href="backend/alembic/versions">Alembic</a>.</sub>

## Giao diện

Bốn góc nhìn trong một tuần học. Chọn ảnh để xem toàn màn hình. Tất cả ảnh bên dưới được chụp từ ứng dụng với dữ liệu giả lập.

| [![Thống kê điểm thi của học sinh](docs/images/progress.webp)](docs/images/progress.webp) | [![Giáo viên sắp xếp tài liệu theo buổi](docs/images/materials.webp)](docs/images/materials.webp) |
| :--- | :--- |
| **Học sinh** · Xem điểm qua từng lần thi, nhận ra chủ đề cần ôn rồi tự luyện. | **Giáo viên** · Chọn tài liệu theo khối, thư mục hoặc buổi học để chuẩn bị bài. |
| [![Lịch làm việc theo ca của trợ giảng](docs/images/shifts.webp)](docs/images/shifts.webp) | [![Quản trị viên tra cứu tài khoản theo vai trò](docs/images/accounts.webp)](docs/images/accounts.webp) |
| **Trợ giảng** · Xem lịch trực trong tuần, nhận ca và gửi yêu cầu đổi ca. | **Quản trị viên** · Tìm tài khoản, xem trạng thái hoạt động và quản lý phiên đăng nhập. |

## Từ ghi danh đến học phí

| Công việc | Luồng sử dụng | Mã nguồn |
| --- | --- | --- |
| Tiếp nhận học sinh | Nhập danh sách Excel, rà hồ sơ và xếp lớp theo khối. | [Học sinh](frontend/src/features/teacher/students) |
| Lên lịch | Xếp lịch tuần, dời buổi, đổi ca, sắp lịch học bù và phân công trợ giảng. | [Lịch dạy](frontend/src/features/teacher/schedule) |
| Trong lớp | Điểm danh, ghi chú từng buổi và theo dõi chuyên cần qua báo cáo lớp. | [Lớp học](frontend/src/features/teacher/classes) |
| Sau buổi học | Tra cứu tài liệu, làm bài tập và tự luyện từ đề Word cá nhân. | [Tự luyện](frontend/src/features/student/practice) |
| Cuối tháng | Đối chiếu buổi tính phí, ghi thu, điều chỉnh phiếu và tính lương theo ca. | [Tài chính](frontend/src/features/teacher/finance) |

**Một lần đổi ca được tính phí thế nào?** Học sinh chuyển từ ca thứ Tư sang ca thứ Bảy và chỉ đi học thứ Bảy thì được tính một buổi. Nếu cả hai ca đã chốt điểm danh có mặt, hệ thống tính hai buổi dù cùng nội dung bài học. Giáo viên đối chiếu và điều chỉnh thủ công nếu cần. [Xem quy tắc học phí](backend/app/modules/finance/teacher/repository.py) · [Ca kiểm thử](backend/tests/test_teacher_attendance.py).

## Phòng thi

Giáo viên có thể dùng đề đã lưu, chọn câu từ ngân hàng hoặc nhập tệp mới. Đề hỗ trợ trắc nghiệm nhiều lựa chọn, đúng/sai và trả lời ngắn.

[![Giáo viên xem số bài đã nộp, phân bố điểm và kết quả nhanh](docs/images/monitor.webp)](docs/images/monitor.webp)

| Tình huống | Cách hệ thống xử lý |
| --- | --- |
| Mất mạng khi làm bài | Trình duyệt giữ tạm đáp án trên thiết bị để gửi lại khi kết nối trở lại. |
| Học sinh chuyển máy | Máy chủ tăng `write_epoch`. Yêu cầu ghi từ phiên cũ bị từ chối với mã `409`, tránh ghi đè câu trả lời mới. |
| Đóng trình duyệt trước khi hết giờ | Tiến trình nền chốt bài quá hạn dựa trên dữ liệu máy chủ đã nhận. |
| Cần đối chiếu kết quả | Học sinh có biên nhận sau khi nộp. Giáo viên có thể xem tiến độ, chấm lại và công bố điểm. |

[Thiết kế phòng thi](docs/design/exam-room.md) · [Xử lý đồng thời](docs/design/exam-room-concurrency.md) · [Kiểm thử với MySQL](backend/tests/test_exam_attempts_mysql.py)

## Đọc đề Toán

**Tệp nguồn**, **đề dùng cho kỳ thi** và **đề hiển thị trong Kho đề** là ba khái niệm riêng. Chỉ tải Word hoặc PDF lên chưa đủ để đưa đề vào Kho.

1. **Nhập tệp.** Với Word, bộ đọc nhận diện cấu trúc câu, lựa chọn và công thức. Với PDF, giáo viên có thể giữ bố cục trang gốc và thiết lập phiếu trả lời.
2. **Kiểm tra công thức.** Bộ đọc ưu tiên LaTeX có sẵn trong MathType. Nếu phải giải mã MTEF, các cấu trúc chưa kiểm chứng được đánh dấu để rà soát. Ảnh gốc là phương án dự phòng.
3. **Duyệt và sử dụng.** Giáo viên kiểm tra nội dung, đáp án và cách chấm trước khi giao bài. Việc lưu vào Kho được quyết định riêng.

<details>
<summary><b>Đọc được công thức có đồng nghĩa với hiển thị đúng?</b></summary>

Trong [bộ mẫu MathType](docs/design/exam-room-formulas.md), bộ đọc giải mã được 332 trên 345 đối tượng. Một số cấu trúc vẫn cần đối chiếu với ảnh gốc. Đây là số đối tượng đọc được từ một bộ mẫu nhỏ, chưa đo độ chính xác hiển thị trên mọi đề.

[Xử lý Word và PDF](docs/design/exam-room-import.md) · [Bộ đọc MathType](backend/app/modules/exams/teacher/imports/readers/mathtype.py) · [Test MTEF](backend/tests/test_exam_mtef.py)

</details>

## Kiến trúc

![Nginx chuyển yêu cầu giao diện tới Next.js và yêu cầu API tới FastAPI. API và tác vụ nền dùng chung MySQL và kho tệp.](docs/images/architecture.webp)

- **Trình duyệt** gọi API trực tiếp. Khi dữ liệu thay đổi, Server-Sent Events báo nhóm dữ liệu cần làm mới. Trình duyệt tải lại qua API có kiểm tra quyền.
- **FastAPI** kiểm tra quyền truy cập tệp đề trước khi giao Nginx gửi nội dung qua `X-Accel-Redirect`.
- **Tiến trình nền** dùng chung ảnh container với API, chốt bài quá hạn, gửi thông báo đến hạn và dọn phiên cũ.

[Thiết kế tổng thể](docs/design/architecture.md) · [Kết nối thời gian thực](frontend/src/lib/liveConnection.ts) · [Kiểm thử kiến trúc](backend/tests/test_architecture.py)

## Dữ liệu

![Một học sinh có nhiều lượt ghi danh. Một lớp có nhiều lượt ghi danh và buổi học. Đề có thể dùng cho nhiều kỳ thi, mỗi kỳ có nhiều lượt làm bài và mỗi lượt có lịch sử điểm riêng.](docs/images/relations.webp)

Mỗi mũi tên đi từ phía một đến phía nhiều. Sơ đồ lược bỏ các bảng phụ và chỉ thể hiện hai nhóm quan hệ. Một kỳ thi có thể không gắn với đề trong Kho.

- [Lớp và lượt ghi danh](backend/app/models/classroom.py) lưu mốc vào lớp. [Lịch học](backend/app/models/schedule.py) giữ liên kết giữa buổi gốc và buổi thay thế.
- [Kỳ thi](backend/app/models/exam.py) xác định người tham gia. [Lượt thi](backend/app/models/exam_attempt.py) giữ thông tin bài làm và liên kết với lịch sử chấm.

## Hiệu năng

**500 học sinh giả lập × 40 câu** trong một lượt thi 15 phút. Sau khi nộp, kết quả đối chiếu khớp **20.000 đáp án** và **500 biên nhận riêng biệt**. Bản sao dữ liệu và tệp cũng được phục hồi để kiểm tra lại.

![P95 HTTP từ rt57 sang API thử nghiệm, tính bằng ms. Vào phòng 4925 xuống 3316, tải PDF 3974 xuống 2226, lưu đồng loạt 1687 xuống 1634, nộp bài 5068 xuống 2357, lưu trong giờ 27 xuống 22.](docs/images/performance.webp)

Ở bản thử, 95% yêu cầu nộp bài hoàn tất trong **2,357 giây**. CPU toàn VPS chạm 100% khi vào phòng và 99% khi nộp bài.

<details>
<summary><b>Điều kiện đo và giới hạn kết quả</b></summary>

Ngày 22/12/2026, môi trường thử tách riêng dùng chung VPS 4 vCPU với hệ thống thật. Bộ phát tải chạy cùng máy. Mỗi cấu hình chạy một lượt, giữ nguyên web rt57 và so sánh API rt57 với API thử `e13ed4ab8457`. Số đo HTTP chưa bao gồm thời gian trình duyệt dựng giao diện trên thiết bị học sinh.

Chênh lệch nhỏ giữa hai lần chạy có thể do dao động tải. Cần đo lại trên hạ tầng đích trước khi chốt sĩ số thi đồng thời. [Đọc báo cáo gốc](docs/planning/optimization-rt57.md).

</details>

## Bảo mật và phân quyền

- **Phạm vi lớp.** Trợ giảng làm việc trong phạm vi phân công và không được xem tài chính. Quyền được kiểm tra tại [API](backend/app/core/dependencies.py).
- **Phiên đăng nhập.** Access token có thời hạn ngắn. Refresh token xoay vòng trong cookie `HttpOnly`. Quản trị viên có thể kết thúc phiên khi cần.
- **Giao dịch.** Mã riêng của lần thu giúp nhận diện yêu cầu gửi lại khi mất phản hồi, tránh ghi thu hai lần. Các thao tác giành chỗ và ghi tiền sử dụng khóa dòng MySQL.

Nếu phát hiện lộ dữ liệu hoặc truy cập vượt quyền, hãy [gửi báo cáo riêng](SECURITY.md). Giữ thông tin học sinh, đề thi thật và thông tin đăng nhập ngoài Issue công khai.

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

## Cấu trúc repo

<details>
<summary><b>Bản đồ thư mục và trách nhiệm của từng tầng</b></summary>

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

</details>

## Chạy trên máy

Cần Python 3.14, Node.js 24 và Docker. Mở PowerShell trên Windows tại thư mục gốc của repo. Xem trước các biến cấu hình trong [mẫu backend](backend/.env.example) và [mẫu frontend](frontend/.env.example).

<details>
<summary><b>Thiết lập lần đầu · Cài thư viện, cấu hình và tạo quản trị viên</b></summary>

**1. Cài đặt**

```powershell
py -3.14 -m venv .venv-314
.\.venv-314\Scripts\python.exe -m pip install -r backend\requirements-dev.txt -c backend\constraints.txt
npm --prefix frontend ci
if (-not (Test-Path backend\.env)) { Copy-Item backend\.env.example backend\.env }
if (-not (Test-Path frontend\.env)) { Copy-Item frontend\.env.example frontend\.env }
```

**2. Cấu hình.** Điền các biến sau. Những biến tùy chọn được giải thích ngay trong tệp mẫu.

| Tệp | Biến | Giá trị |
| --- | --- | --- |
| `backend/.env` | `MYSQL_*` | Tài khoản và tên cơ sở dữ liệu |
| `backend/.env` | `SECRET_KEY` | Chuỗi ngẫu nhiên từ 32 ký tự, ngắn hơn thì API không khởi động |
| `backend/.env` | `ALLOWED_ORIGINS` | `http://localhost:5173` |
| `frontend/.env` | `NEXT_PUBLIC_API_URL` | `http://localhost:8000` |

**3. Tạo cơ sở dữ liệu và tài khoản quản trị**

```powershell
Set-Location backend
docker compose up -d --wait mysql
..\.venv-314\Scripts\python.exe -m alembic upgrade head
..\.venv-314\Scripts\python.exe -m scripts.create_admin
Set-Location ..
```

</details>

Sau khi thiết lập lần đầu, khởi động MySQL, API, tiến trình chốt bài và web từ thư mục gốc.

```powershell
.\start-lms.ps1
```

Để thử bản build trên máy, dùng `.\start-lms.ps1 -Production` thay cho lệnh trên.

Mở [localhost:5173](http://localhost:5173/login) và đăng nhập bằng tài khoản quản trị vừa tạo, sau đó tạo tài khoản giáo viên. Tài liệu API nằm ở [localhost:8000/docs](http://localhost:8000/docs), chỉ mở khi không chạy `ENVIRONMENT=production`.

## Kiểm thử

[GitHub Actions](.github/workflows/ci.yml) chạy kiểm tra cho pull request, các lần đẩy lên `main` và theo lịch sáng thứ Hai. Bộ kiểm thử trình duyệt đi qua phòng thi PDF với chế độ cảm ứng, API và MySQL thật.

<details>
<summary><b>Chạy pytest, ESLint, TypeScript, test Node và build</b></summary>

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
Set-Location ..
```

</details>

<details>
<summary><b>Kiểm thử đồng thời trên MySQL</b></summary>

Các ca tranh chấp và khóa dòng cần MySQL thật. Chúng ghi và xóa dữ liệu nên chỉ chạy trên cơ sở dữ liệu có chữ `test` trong tên, `conftest.py` từ chối mọi tên khác. Mở một cửa sổ PowerShell riêng ở thư mục gốc và thay `<MYSQL_USER>` bằng tài khoản MySQL của ứng dụng.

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

</details>

<details>
<summary><b>Các bước CI và cập nhật thư viện</b></summary>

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

</details>

## Phát hành và phục hồi

Web, API và tiến trình chốt bài chạy trong ba container Podman sau Nginx. [Workflow CI](.github/workflows/ci.yml) kiểm tra bản dựng. Phát hành lên VPS là bước riêng.

| Giai đoạn | Điểm cần kiểm tra |
| --- | --- |
| Trước khi phát hành | Chọn commit đã có trên `main`, kiểm tra người dùng đang hoạt động và lượt thi đang mở. |
| Đổi phiên bản | Sao lưu, thay container, kiểm tra trạng thái sẵn sàng và phản hồi của ứng dụng. |
| Khi gặp sự cố | Kiểm tra tương thích schema và volume trước khi quay lại phiên bản cũ. Phục hồi dữ liệu là thao tác riêng, cần kiểm chứng trên môi trường cách ly. |

Bản sao lưu hằng ngày được mã hóa và giữ trên VPS cùng máy Windows. [Quy trình vận hành](deploy/README.md) · [Kịch bản đóng gói](deploy/release/package.sh)

## Hướng phát triển

Theo [roadmap](docs/PROJECT_ROADMAP.md), các hạng mục đang dự kiến gồm tạo phiếu đáp án tự động từ PDF, hỗ trợ PDF trong Tự luyện, bổ sung bản sao lưu trên đám mây và xây trang đăng ký học riêng. Hiện tại học sinh dùng **Word** khi tự tải đề lên Tự luyện.

## Tài liệu

**Sổ tay PDF theo thiết bị**

| Vai trò | Máy tính | Điện thoại |
| --- | --- | --- |
| Giáo viên | [Máy tính · 84 trang](docs/huong-dan/Vision-Giao-vien-May-tinh.pdf) | [Điện thoại · 88 trang](docs/huong-dan/Vision-Giao-vien-Dien-thoai.pdf) |
| Học sinh | [Máy tính · 45 trang](docs/huong-dan/Vision-Hoc-sinh-May-tinh.pdf) | [Điện thoại · 47 trang](docs/huong-dan/Vision-Hoc-sinh-Dien-thoai.pdf) |
| Trợ giảng | [Máy tính · 41 trang](docs/huong-dan/Vision-Tro-giang-May-tinh.pdf) | [Điện thoại · 43 trang](docs/huong-dan/Vision-Tro-giang-Dien-thoai.pdf) |

**Sổ tay sử dụng** · [Học sinh](docs/USER_GUIDE.md#học-sinh) · [Giáo viên](docs/USER_GUIDE.md#giáo-viên) · [Trợ giảng](docs/USER_GUIDE.md#trợ-giảng) · [Quản trị viên](docs/USER_GUIDE.md#quản-trị-viên) · [Xử lý sự cố](docs/USER_GUIDE.md#xử-lý-sự-cố)

| Bạn muốn tìm hiểu | Điểm bắt đầu |
| --- | --- |
| Một thay đổi đi qua những tầng nào? | [Kiến trúc](docs/design/architecture.md) · [Frontend](frontend/README.md) · [Các model hiện tại](backend/app/models) |
| Lịch học và lớp liên kết ra sao? | [Thiết kế dữ liệu ban đầu](docs/design/database.md) · [Lịch sử migration](backend/alembic/versions) |
| Vì sao đáp án không bị ghi đè khi chuyển máy? | [Phòng thi](docs/design/exam-room.md) · [Đồng thời](docs/design/exam-room-concurrency.md) |
| Đề Word được xử lý thế nào? | [Nhập đề](docs/design/exam-room-import.md) · [Công thức](docs/design/exam-room-formulas.md) |
| Cần chuẩn bị gì trước kỳ thi? | [Đo tải](docs/planning/optimization-rt57.md) · [Vận hành và sao lưu](deploy/README.md) |

Các tài liệu thiết kế có cả phương án từng được đề xuất. Đối chiếu với mã nguồn ở phiên bản đang dùng trước khi áp dụng.

## Đóng góp

Đọc [hướng dẫn đóng góp](CONTRIBUTING.md) và [nhật ký thay đổi](CHANGELOG.md). Khi báo lỗi, hãy mô tả vai trò, dữ liệu mẫu, các bước tái hiện và kết quả mong đợi.

[Mẫu báo lỗi](.github/ISSUE_TEMPLATE/bug.yml) · [Đề xuất cải tiến](.github/ISSUE_TEMPLATE/feature.yml) · [Mẫu pull request](.github/pull_request_template.md) · [Báo cáo bảo mật riêng](SECURITY.md)

## Giấy phép

Vision Education LMS được phát hành theo [giấy phép MIT](LICENSE).

<p align="center">
  <a href="#thi-thử">Thi thử</a>　·　
  <a href="docs/images/vision-education.webp">Banner</a>　·　
  <a href="docs/images/social-preview.png">Ảnh chia sẻ</a>　·　
  <a href="#giao-diện">Trở lại thư viện ảnh ↑</a>
</p>
