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
| 10. Xếp hạng | Đã triển khai trong lượt mở rộng với kết quả thi tập trung đã công bố và hàng ẩn danh của bạn cùng nhóm dự thi. | `ed771b6` |
| 11. Tỷ lệ đúng theo chủ đề | Đã triển khai nhãn từng câu do cô nhập và dữ liệu từ lượt mới nhất đủ điều kiện xem đáp án. | `5d690fa` |
| 12. Rà PDF | `TeacherPdfReview` dựng phiếu tự động theo cấu trúc hợp lệ, cho cô sửa và lưu cùng tệp gốc. 25 test PDF qua. Loại tự luận vẫn chờ chốt cách nộp và chấm. | — |
| 13. Hồi quy | 937 qua, 45 cảnh báo, 0 bỏ qua với MySQL bật. TypeScript và ESLint toàn frontend qua. Chạy riêng ba ca sweeper trên cây cuối đều qua. Đã xóa container cùng DB thử tạm và tệp mật khẩu test. | — |

Đối chiếu test và commit bằng `git log --oneline 2379aee..HEAD`. Log test lưu trong TEMP.

Khi nghiệm thu, mở hai phiên trình duyệt để xác nhận biên nhận sau mất mạng, Kho đề sau khi phát hành ở tab khác, kết quả luyện khi đề đổi trạng thái, và bảng trong tệp gốc ở 390 px. Chưa đo lại tải 300 qua Internet. Phiên này chỉ commit local trên nhánh review. VPS thật chưa thay đổi.

## Tiếp tục sau khi mở rộng phạm vi

- `5ee5744` Cài đặt học sinh hiển thị tài khoản và mở luồng đổi mật khẩu hiện có. ESLint, TypeScript và build thành công.
- `ed771b6` Bảng xếp hạng kỳ thi tập trung đã đóng, có công bố và đúng lớp dự thi. Ẩn danh bạn học. Tổng hợp lấy lượt mới nhất, trung bình điểm quy đổi rồi so thời gian. 48 test, TypeScript, ESLint, build qua.
- Thống kê chủ đề lưu nhãn cô nhập riêng với nội dung đề, trả số đúng và tổng câu có nhãn của lượt mới nhất trong kỳ thi đã công bố đáp án. Migration `c8ea62bfea24` trên DB thử, 49 test liên quan qua cùng TypeScript, ESLint và build.
- Đính chính tự luận. Hồ sơ chốt ngày 03/12/2026 đã loại thi tự luận khỏi phạm vi.
- `5d690fa` là commit thống kê chủ đề đã kiểm thử ở trên.
- `9cc427b` Tạo đề trả lời ngắn từ câu của giáo viên, giữ thứ tự chọn và sao chép chủ đề. Kiểm tra phiên bản để chặn câu vừa sửa. 50 test liên quan, TypeScript, ESLint và build qua.
- `0e5084d`, `81c7cd4` Tài chính dùng sổ học phí thật. Giáo viên nhập số phải thu, ghi/hủy phiếu, đối soát theo tháng nhận tiền và xuất Excel. Test MySQL xác minh chống thu vượt công nợ, gửi lại và sửa số phải thu từ dữ liệu cũ. Migration thử `d4e2e209f8b1`. Frontend build qua.
- Rà sâu SSE. Test Node tái hiện mất thay đổi giữa GET đầu và bản tin đầu. Màn hình đọc lại sau bản tin đầu, chuông chỉ báo thay đổi sau đó. 51 test backend liên quan, test Node, TypeScript, ESLint và build qua.
- `25bff75` Chọn ngẫu nhiên không lặp theo bộ lọc khối, chủ đề và độ khó. Xóa có kiểm phiên bản. 51 test backend, TS, ESLint, build và Chrome qua cả luồng tạo đề từ kho rồi xóa câu nguồn.
- Chrome với ba phiên đăng nhập thật trên DB thử kiểm Cài đặt, mở đổi mật khẩu, xếp hạng ẩn danh, thống kê có dữ liệu và lập phiếu thu. Tín hiệu thêm khoản phải thu ở phiên thứ hai sau 335 ms trong một lượt local.
- `eaa706c` Rà tải tự chốt 300 lượt đề 40 câu trên một máy, MySQL Docker và HTTP local. Trước sửa tối đa 6.136 ms. Gom theo kỳ và quét mỗi giây tối đa 2.234 ms. Sau gom theo kỳ và cấu hình 250 ms, hai lượt đủ 300/300, tối đa 532 và 1.053 ms kể từ hết ân hạn 30 giây đến lúc API trả biên nhận sau SSE. 12 test thu bài, tranh chấp và xử lý muộn trên MySQL cùng 4 test tham số sweeper qua. Các số đo này dành cho local, cần đo lại khi được phép đưa lên VPS.
- Không tự suy ra học phí từ chuyên cần. Số phải thu do cô nhập, sửa có kiểm bản cũ và số đã thu. Công nợ tính theo kỳ, lịch sử và thực thu tính theo ngày nhận. Hủy phiếu giữ lại lịch sử.
- `803f44e` là commit hồi phục trạng thái từ bản tin SSE đầu. `6cf3e31` thêm lối gắn nhãn ngay trong Cài đặt kỳ thi, kể cả đề lưu riêng.
- **Nghiệm thu cuối.** 945 test qua, 0 bỏ qua, 45 cảnh báo, chạy trên DB MySQL 8.4 thử mới nâng từ đầu đến `d4e2e209f8b1`. Test Node SSE, TypeScript, ESLint và build Next.js đều qua. Chrome đăng nhập thật vào ứng dụng thử, mở câu có bảng 6 cột. Viewport 390 px, trang 390 px, bảng 332/332 px. Sửa nhãn đề riêng ở phiên cô cập nhật ngay tab thống kê đang mở của học sinh. Đã dừng API và web thử, xóa container DB tạm và token test.
- **Điểm duyệt.** Ba bước chỉ có thể xác nhận ở lượt triển khai riêng là gắn vùng lưu chung cho sweeper, chọn tần suất 250 ms sau khi đo tải VPS, và nghiệm thu lại với tải qua Internet. Thu tiền vẫn do giáo viên ghi nhận, theo nghiệp vụ đã thử. Tuyển sinh qua form và các thẻ Dashboard đã hoãn trước đó giữ ngoài danh sách này. Giữ file hook và lịch sử trò chuyện có sẵn ở local, không đưa vào commit.
