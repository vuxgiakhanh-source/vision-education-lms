@AGENTS.md

## Ghi chú cho Claude Code

- Tuân thủ toàn bộ quy tắc trong `AGENTS.md` (xem các chỗ nhắc tới "Codex" là vai trò trợ lý đang làm việc).
- Nếu một phiên khác bỏ qua cú pháp `@AGENTS.md`, hãy đọc trực tiếp `AGENTS.md` trước khi phản hồi hoặc sửa file.

## Việc cần nhắc khi tiếp tục Phòng thi ảo

- **Tự tạo phiếu đáp án từ PDF (đã chốt 30/11/2026, chưa triển khai theo luồng mới).** Nếu người dùng hỏi làm tiếp Phòng thi ảo hoặc hỏi việc còn dang dở, nhắc đầu việc này. Khi được giao triển khai, đọc mục **PDF và phiếu trả lời** trong [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md) rồi đối chiếu mã hiện tại, bắt đầu ở `frontend/src/features/teacher/exams/imports/review/TeacherPdfReview.tsx`.
- Giữ PDF nguyên trang để xem. Dùng kết quả đọc PDF để tự lập phiếu theo số câu trắc nghiệm, đúng/sai và tự luận. Cô kiểm, chỉnh cấu trúc rồi tự điền đáp án. Việc lập phiếu không phụ thuộc vào ảnh cắt từng câu. Đối chiếu số câu trên phiếu với số in trên đề, kể cả khi bộ đọc bỏ sót một câu hoặc PDF có nhiều đề.
- Phiếu hiện có **Trả lời ngắn**. Khi làm đến **Tự luận**, xác nhận cách nhập và chấm với người dùng theo các câu còn mở trong hồ sơ dự án.
