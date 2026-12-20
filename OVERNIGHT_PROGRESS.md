# LMS qua đêm

- Nhánh `codex/overnight-lms`, xuất phát từ `2379aee`.
- Dừng khi xong danh sách hoặc 07:00 ngày 22/12/2026 theo giờ máy. Dùng MySQL Docker riêng `vision_overnight_test`, port 33326. Giữ nguyên production.

| Mục | Kết quả | Commit |
| --- | --- | --- |
| 1. MySQL | Migration đến `ba7105ef643c`. Vòng đầu 935 qua, 2 lỗi ở điểm đồng bộ test đã lạc hậu. Giữ nguyên kiểm tra một suất trống chỉ một em vào được và hai lần nộp trả cùng kết quả. Chạy lại hai lỗi cùng các ca sweeper liên quan, 7 qua. | `0ce2727` |
| 2. Tín hiệu sweeper | Ghi cách dùng chung volume API và sweeper. Hai tiến trình Python local phát và đọc được cùng revision. Cấu hình Podman thật cần áp dụng ở lượt có quyền deploy. | `1041475` |
| 3. Tự chốt bài | Màn chờ biên nhận đọc lại khi nhận tín hiệu xét bài hết hạn. Test MySQL dùng hai học sinh, gọi đúng entry point sweeper, kiểm tra revision, biên nhận và bản nộp muộn. Giữ ân hạn 30 giây. Chưa đo tốc độ SSE sau ân hạn. | `9768ece`, `bf7d138` |
| 4. Điểm danh | Khi chốt có thay đổi, phát schedule và reports sau commit. Chạy lại không phát thêm. | `3f90d74` |
| 5. Lớp hết hạn | Sau giải phóng, cập nhật lớp, lịch, thành viên, danh sách và báo cáo. Test giữ học sinh đến hết buổi cuối đã dời và đảm bảo chạy lặp vô hại. | `4257516` |
| 6. Kho và bộ chọn đề | Tín hiệu riêng theo giáo viên từ tạo, sửa và phát hành đề. Chặn chọn đề đã biến mất khỏi danh sách. Test ánh xạ revision và ESLint qua. | `ad44a31` |
| 7. Tìm kiếm | Tải lại kết quả khi lớp, học sinh hoặc kho tài liệu đổi. ESLint qua. | `948d8a4` |
| 8. Kết quả tự luyện | Tải lại theo sự kiện và xử lý khi đề đóng/mở lại. Giữ lối đồng bộ riêng của lượt đang làm. ESLint qua. | `78f1b4c` |
| 9. Bảng 390 px | Dùng CSS thật trong fixture Chrome 390 px. Trang rộng 390 px, bảng số 6 cột vừa khung 332 px. Bảng dài 675 px vẫn cuộn trong vùng riêng 332 px. Chưa đo lại toàn màn phòng luyện với tệp gốc. | `dcdbe3d`, `19b6932` |
| 10. Xếp hạng | Còn mở tên hiển thị, ai được xem và phạm vi top N. Quy tắc đã chốt gồm chỉ lấy kỳ thi tập trung và hai bộ lọc kỳ thi, lớp. Chờ chốt phần hiển thị dữ liệu học sinh trước khi nối API. | — |
| 11. Tỷ lệ đúng theo chủ đề | Chưa có nhãn theo câu cho đề thi chính thức. Hồ sơ còn mở danh mục, nơi giáo viên gắn nhãn và cách tính lượt làm lại. Nhãn của câu lẻ tự luyện là dữ liệu khác. | — |
| 12. Rà PDF | `TeacherPdfReview` dựng phiếu tự động theo cấu trúc hợp lệ, cho cô sửa và lưu cùng tệp gốc. 25 test PDF qua. Loại tự luận vẫn chờ chốt cách nộp và chấm. | — |
| 13. Hồi quy | 937 qua, 45 cảnh báo, 0 bỏ qua với MySQL bật. TypeScript và ESLint toàn frontend qua. Chạy riêng ba ca sweeper trên cây cuối đều qua. Đã xóa container cùng DB thử tạm và tệp mật khẩu test. | — |

Đối chiếu test và commit bằng `git log --oneline 2379aee..HEAD`. Log test lưu trong TEMP và hai mục còn chờ quyết định ở hàng 10–11.

Khi nghiệm thu, mở hai phiên trình duyệt để xác nhận biên nhận sau mất mạng, Kho đề sau khi phát hành ở tab khác, kết quả luyện khi đề đổi trạng thái, và bảng trong tệp gốc ở 390 px. Chưa đo lại tải 300 qua Internet. Phiên này chỉ commit local trên nhánh review. VPS thật chưa thay đổi.
