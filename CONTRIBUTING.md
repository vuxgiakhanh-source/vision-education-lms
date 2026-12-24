# Đóng góp cho Vision Education LMS

Một thay đổi tốt giúp người duyệt trả lời được ba câu hỏi. Ai dùng chức năng này? Hành vi nào thay đổi? Làm thế nào để kiểm tra lại?

## Chọn nơi bắt đầu

| Trường hợp | Cách xử lý |
| --- | --- |
| Lỗi có thể tái hiện với dữ liệu mẫu | [Báo lỗi](https://github.com/vuxgiakhanh-source/vision-education-lms/issues/new?template=bug.yml) |
| Đề xuất thay đổi quy trình | [Mô tả nhu cầu](https://github.com/vuxgiakhanh-source/vision-education-lms/issues/new?template=feature.yml) và tiêu chí hoàn thành |
| Lộ thông tin hoặc truy cập vượt quyền | [Gửi báo cáo riêng](SECURITY.md) |

## Chuẩn bị thay đổi

1. Làm theo [hướng dẫn chạy trên máy](README.md#chạy-trên-máy). Dùng cơ sở dữ liệu riêng với tài khoản và lớp giả lập.
2. Tạo nhánh từ `main`, ví dụ `git switch -c fix/student-weekly-scroll`. Giữ mỗi pull request trong một luồng có thể nghiệm thu độc lập.
3. Với lỗi, tái hiện trước khi sửa. Với tính năng, xác định vai trò được phép thao tác và kết quả mong đợi khi dữ liệu đã thay đổi giữa hai lần mở màn hình.

## Đặt code ở đâu?

- **Giao diện** — Đặt màn hình theo vai trò trong [features](frontend/src/features). Giữ component riêng cạnh màn hình sử dụng. Dùng Tailwind CSS, không thêm tệp CSS hay CSS Modules.
- **API** — Trong [modules](backend/app/modules), router chuyển đổi HTTP, service áp dụng nghiệp vụ và repository truy vấn dữ liệu. Kiểm tra quyền tại API kể cả khi giao diện đã ẩn nút.
- **Dữ liệu** — Thay đổi model đi kèm migration Alembic. Mô tả ảnh hưởng lên bản ghi hiện có và cách phục hồi nếu nâng cấp thất bại.

## Tự kiểm tra trước khi gửi

| Phạm vi | Bằng chứng nên có |
| --- | --- |
| Giao diện | Ảnh trước và sau trên điện thoại và máy tính. Kiểm tra bàn phím, nội dung dài và danh sách trống. |
| Quyền truy cập | Một ca hợp lệ và một ca ngoài phạm vi lớp hoặc vai trò. |
| Thi, điểm danh, tài chính | Kiểm tra gửi lại yêu cầu, hai phiên thao tác và thay đổi dữ liệu giữa chừng. Dùng MySQL thử cho ca có khóa dòng. |
| Tài liệu | Kiểm tra liên kết và chạy lại các lệnh đã sửa trong môi trường sạch. |

Chạy [các kiểm thử liên quan](README.md#kiểm-thử) và xem [workflow CI](.github/workflows/ci.yml). Ghi rõ môi trường, lệnh, kết quả và phần chưa kiểm tra. Dùng `git diff --cached --check` và đọc lại `git diff --cached` để loại tệp cá nhân, dữ liệu thật và thông tin đăng nhập.

## Gửi pull request

Đặt tiêu đề theo phạm vi và hành vi, ví dụ **Lịch học · Giữ tuần đang xem khi đổi tab**. Điền [mẫu pull request](.github/pull_request_template.md), dẫn tới Issue liên quan nếu có. Cập nhật [nhật ký thay đổi](CHANGELOG.md) khi luồng sử dụng hoặc cách vận hành thay đổi.

Để cập nhật [demo ngoại tuyến](docs/demo/index.html), sửa HTML và các lớp Tailwind ngay trong tệp, chạy `node docs/demo/build.cjs` sau khi cài thư viện frontend rồi mở lại trang. Khối style do lệnh này tạo tự động.
