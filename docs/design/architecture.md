# Thiết kế tổng thể

Cập nhật ngày 24/12/2026 theo mã đang chạy. [Bản đồ thư mục](../../README.md#cấu-trúc-repo) nằm ở README.

## Các thành phần

```mermaid
flowchart LR
    U["Trình duyệt"] -->|HTTPS| N["Nginx"]
    N -->|trang web| W["Next.js"]
    N -->|/api| A["FastAPI · 4 worker"]
    N -->|tự gửi tệp đề| F[("Kho tệp đề")]
    A --> D[("MySQL 8.4")]
    A --> F
    S["Tiến trình chốt bài"] --> D
    S --> F
    D -->|mỗi đêm, mã hóa| B["Sao lưu trên VPS và máy Windows"]
    F --> B
```

- **Next.js** chỉ phục vụ khung trang. Dữ liệu do trình duyệt gọi thẳng API, nên quyền xem luôn do API quyết định.
- **FastAPI** xác thực, kiểm quyền và áp dụng quy tắc nghiệp vụ. Tệp đề được API kiểm quyền rồi giao Nginx gửi qua `X-Accel-Redirect`.
- **Tiến trình chốt bài** (`scripts.sweep_attempts`) nộp hộ lượt thi quá hạn, gửi thông báo đến hạn và dọn phiên cũ. Nó dùng cùng ảnh container với API.
- **MySQL** là nơi duy nhất giữ trạng thái chung. Hệ thống không dùng Redis hay hàng đợi riêng.

## Phân chia mã nguồn

- Mã của một luồng nằm cạnh luồng đó. Mã nhiều luồng cùng nghiệp vụ dùng nằm ở module cha. Chỉ thứ dùng qua nhiều nghiệp vụ mới vào `lib`, `components` hoặc `core`.
- Quy tắc tính điểm, thời hạn và xáo đề nằm trong `backend/app/modules/exams/domain`, không truy cập cơ sở dữ liệu. [homework.py](../../backend/app/modules/exams/homework.py) điều phối bài tập khi đổi buổi, có dùng lịch học và thông báo nên nằm ngoài `domain`.
- [Test kiến trúc](../../backend/tests/test_architecture.py) chặn service dùng FastAPI, quy tắc thuần truy cập cơ sở dữ liệu và tệp test nhập chéo nhau.
- Giao diện chỉ dùng lớp Tailwind. Dự án không có CSS Modules.

## Cập nhật tức thì

Trình duyệt giữ một kết nối Server-Sent Events. Khi dữ liệu đổi, API gửi tên nhóm dữ liệu, trình duyệt tự gọi lại API để lấy bản mới, nên tín hiệu không mang dữ liệu riêng tư. [liveConnection.ts](../../frontend/src/lib/liveConnection.ts) nối lại khi mạng gián đoạn.

## Đồng thời

- Thao tác giành chỗ (đổi ca, xếp lớp) và thao tác tiền khóa dòng trong MySQL. Khi hai người cùng sửa, người sau nhận 409 kèm lời nhắc tải lại.
- Yêu cầu có thể bị gửi lại do mất mạng mang mã riêng để không ghi hai lần.
- Phòng thi có quy tắc riêng, xem [xử lý đồng thời trong phòng thi](exam-room-concurrency.md).

[Thiết kế dữ liệu](database.md)
