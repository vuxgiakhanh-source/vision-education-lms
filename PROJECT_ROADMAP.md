# Roadmap Vision Education LMS

LMS dành cho trung tâm Toán khối 10–12. Ưu tiên nghiệm thu phòng thi trước khi triển khai vai trò admin và trợ giảng.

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
- Đã có báo cáo kết quả, xếp hạng, phân tích câu hỏi và thống kê học kỳ. Xem phạm vi và kết quả thử trong hồ sơ dự án.
- Cần phân biệt kiểm tải API với thời gian vẽ trang đầu trên máy học sinh. Học sinh vào muộn vẫn phải tải PDF trực tiếp.

---

### 3. 🗺️ Module 3: Lộ trình Học tập & Tóm tắt Kiến thức (Roadmap & Weekly Summary)
- **Mục tiêu:** Tổng hợp lộ trình theo tuần, tóm tắt lý thuyết/công thức cốt lõi và hỏi đáp dưới từng tuần học hoặc bài tập.
- **Hiện trạng:** Giáo viên và học sinh đã có màn Tài liệu kết nối API. Lộ trình và hỏi đáp là mục tiêu riêng.

---

### 4. 📅 Module 4: Lịch học, Điểm danh & Thông báo Lớp học
- **Đã có:** Thời khóa biểu tuần theo khối 10–12, nhận diện ca đăng ký và buổi học tiếp theo, đổi ca tạm thời và đổi ca cố định (có khóa dòng MySQL), lịch dạy giáo viên kèm dời/hoán đổi buổi.
- Đã có điểm danh, báo cáo, nhập học sinh từ Excel và thông báo theo người nhận.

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
| Thi PDF và nhập Word | **Đã diễn tập** | 500 phiên HTTPS, Chrome mô phỏng cảm ứng, 15 tệp Word. Còn nghiệm thu thiết bị và lớp thật. |
| Điểm danh, Excel, Tài liệu, Tài chính | **Đã có luồng sử dụng** | Xem các mốc kiểm thử và phạm vi trong hồ sơ dự án. |
| Admin và trợ giảng | **Sau nghiệm thu** | Dùng chung màn giáo viên cho trợ giảng, loại quyền Tài chính từ API đến giao diện. Còn chốt quyền admin. |
| Cộng đồng và vinh danh | **Ý tưởng** | Chat theo khối và bảng thành tích nhiều năm. |

Khi chọn sprint mới, lấy một đầu việc từ bảng này, xác định dữ liệu cần chuẩn bị và ca nghiệm thu. Sau demo, cập nhật [hồ sơ dự án](PROJECT_CONTEXT.md) với kết quả đã kiểm tra và các quyết định mới.
