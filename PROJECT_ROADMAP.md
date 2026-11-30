# Roadmap Vision Education LMS

LMS dành cho trung tâm Toán khối 10–12. Các luồng lõi gồm xác thực phiên, Lịch học/đổi ca, Lịch dạy giáo viên và Phòng thi ảo (DOCX/PDF) đã được triển khai và kiểm thử; trọng tâm tiếp theo là hoàn thiện các màn phụ trợ, nghiệp vụ điểm danh/Excel, kiểm thử E2E và vận hành production.

[Hồ sơ dự án](PROJECT_CONTEXT.md) · [Thiết kế tổng thể](docs/design/architecture.md) · [Thiết kế dữ liệu](docs/design/database.md) · [Design system](docs/design/design-system.md) · [Đặc tả Weekly](docs/design/weekly.md) · [Sprint Weekly](docs/planning/weekly-sprint.md)

---

## Phạm vi tính năng

Danh sách này gồm cả các phần đã hoàn thành lõi, phần đang hoàn thiện và các ý tưởng cho mốc sau. Dùng bảng mốc bên dưới để xem trạng thái triển khai.

### 1. 🛡️ Module 1: Authentication & Phân quyền (RBAC)
- **Đã có:** Đăng nhập SĐT & mật khẩu băm Bcrypt (cô lập worker khi tải dồn, chống brute-force `429`), cấp JWT access token + xoay refresh token (`POST /auth/refresh`), đổi mật khẩu bắt buộc lần đầu, Axios interceptor tự làm mới phiên.
- **Mở rộng sau:** Phân quyền chi tiết cho vai trò quản trị viên và trợ giảng theo từng luồng nghiệp vụ.

---

### 2. 🏛️ Module 2: Phòng Luyện đề & Thi ảo THPTQG (CBT Engine)
- **Đã có (lõi thi trực tuyến):**
  - Nhập đề từ **DOCX** (hỗ trợ MathType sang LaTeX, ảnh nhúng) và **PDF** (trình đọc trang gốc + phiếu trả lời), duyệt & đặt đáp án trước khi chốt.
  - Tạo nháp tự lưu + khôi phục tệp nguồn, Kho đề, phát hành chốt danh sách học sinh, đảo đề theo phiên bản (`shuffle_version`).
  - Phòng thi toàn màn hình, đồng hồ đếm ngược theo giờ server + tự động nộp khi hết giờ (`sweep_attempts`), bảng điều hướng câu hỏi, hỗ trợ `KaTeX` và đủ 3 định dạng: Trắc nghiệm 4 đáp án, Đúng/Sai, Trả lời ngắn.
  - Tự lưu mỗi 15 giây + lưu tạm trên thiết bị, chuyển thiết bị (`take-over`), nộp bài lấy biên nhận, xem lại bài làm.
  - Giám sát giáo viên: theo dõi trạng thái học sinh, gia hạn phòng/gia hạn riêng, chốt bài, duyệt bài đến muộn, hủy kỳ thi, xuất kết quả `.xlsx`/`.csv`.
- **Chưa làm / Mốc sau:**
  - Nối theo dõi vi phạm nâng cao (`room/integrity/`), hoàn thiện hai công tắc xem thử ở màn Tạo kỳ thi (vào sớm 10 phút, tự lưu Kho đề), chỉnh lịch/chấm lại sau khi phát hành.
  - **Thống kê & Đánh giá chuyên sâu (Exam Analytics):** Bảng xếp hạng thật (Leaderboard), thống kê điểm theo học kỳ, phân tích lỗ hổng kiến thức (Weakness Gap Analysis), phân loại độ khó 4 mức và Item Analysis.

---

### 3. 🗺️ Module 3: Lộ trình Học tập & Tóm tắt Kiến thức (Roadmap & Weekly Summary)
- **Mục tiêu:** Tổng hợp lộ trình theo tuần, tóm tắt lý thuyết/công thức cốt lõi và hỏi đáp dưới từng tuần học hoặc bài tập.
- **Hiện trạng:** Giao diện Tài liệu trên Dashboard mới ở mức dữ liệu mẫu; chưa có API và DB cho nội dung học.

---

### 4. 📅 Module 4: Lịch học, Điểm danh & Thông báo Lớp học
- **Đã có:** Thời khóa biểu tuần theo khối 10–12, nhận diện ca đăng ký và buổi học tiếp theo, đổi ca tạm thời và đổi ca cố định (có khóa dòng MySQL), lịch dạy giáo viên kèm dời/hoán đổi buổi.
- **Đang chờ triển khai:**
  - **Điểm danh buổi học:** Đã có bảng `session_attendances` (mới lưu có mặt); cần bổ sung cột trạng thái (Có mặt, Đi muộn, Vắng mặt), API ghi điểm danh và giao diện giáo viên + xuất báo cáo số buổi học theo tháng ra Excel.
  - **Nhập danh sách học sinh từ Excel:** Tạo tài khoản hàng loạt từ bảng tính.
  - **Thông báo thời gian thực & Lịch sử lớp học:** Thông báo khi giáo viên đổi/dời lịch và nhật ký buổi học.

---

### 5. 💬 Module 5: Kênh Chat & Cộng đồng Học tập
- Kênh chat theo khối, trao đổi học tập, chia sẻ tài liệu và hỏi bài với trợ giảng.

---

### 6. 🏆 Module 6: Bảng Thành tích & Vinh danh (Hall of Fame)
- Bảng vàng thành tích qua các năm để tạo động lực cho học sinh khóa sau.

---

## Tiến độ và thứ tự triển khai

| Mốc | Trạng thái | Kết quả / Việc còn lại |
| --- | --- | --- |
| Nền tảng tài khoản & phiên | **Đã xong lõi** | Đăng nhập, xoay refresh token, đổi mật khẩu, hồ sơ `/me`, cô lập bcrypt worker và rate limit. |
| Lịch học tuần & Lịch dạy | **Đã xong lõi** | Học sinh xem lịch tuần đúng khối, buổi tiếp theo; giáo viên xem lịch dạy, dời và hoán đổi buổi. |
| Đổi ca tạm & Đổi ca cố định | **Đã xong lõi** | Kiểm tra quy tắc tuần dạy/sĩ số, khóa dòng MySQL, giao diện chọn ca và xác nhận. |
| Phòng thi ảo (lõi) | **Đã xong lõi** | Nhập DOCX/PDF, nháp tự lưu, Kho đề, phát hành, vào thi fullscreen, tự lưu/nộp/đổi máy, giám sát, kết quả & xuất Excel; đã thử tải 500 học sinh đồng thời. |
| Hoàn thiện Phòng thi & Vận hành | **Tiếp theo** | Chốt các nút/công tắc đang ở chế độ xem thử, nối `room/integrity/`, E2E frontend trong CI, cấu hình domain/HTTPS và sao lưu MySQL tự động ngoài VPS. |
| Điểm danh & Tiện ích Excel | **Chưa làm** | API/UI điểm danh 3 trạng thái, xuất báo cáo số buổi học tháng `.xlsx`, nhập danh sách học sinh từ Excel. |
| Nội dung học & Tài liệu | **Chưa làm** | Gắn tài liệu, lộ trình theo tuần dạy và liên kết bài luyện tập. |
| Phân tích, cộng đồng & vinh danh | **Mốc sau** | Bảng xếp hạng thật, thống kê theo chủ đề, Item Analysis, chat theo khối và bảng vinh danh. |

Khi chọn sprint mới, lấy một đầu việc từ bảng này, xác định dữ liệu cần chuẩn bị và ca nghiệm thu. Sau demo, cập nhật [hồ sơ dự án](PROJECT_CONTEXT.md) với kết quả đã kiểm tra và các quyết định mới.
