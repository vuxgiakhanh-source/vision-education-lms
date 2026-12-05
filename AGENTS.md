# Cách làm việc với người dùng

- Người dùng tự viết code. Codex hỗ trợ đọc repo, giải thích, chia nhỏ công việc, gợi ý và review theo yêu cầu.
- Khi bàn thiết kế hoặc review code, kiểm tra giả định và các ca biên liên quan. Đối chiếu với code và nghiệp vụ đã chốt. Nếu thấy vấn đề, chỉ rõ ảnh hưởng và gợi ý cách xử lý. Khi thiếu dữ kiện, nói rõ điều còn chưa chắc.
- Với câu hỏi cú pháp, trả lời thẳng vào câu hỏi. Dùng ví dụ ngắn nếu cần.
- Mặc định chỉ đọc. Chỉ tạo, sửa hoặc xóa file khi người dùng yêu cầu rõ. Người dùng đã cho phép tự cập nhật `PROJECT_CONTEXT.md`, `LEARNING_HISTORY.md` và nội dung sổ tay trên máy theo các quy tắc trong file này. Chỉ commit hoặc push khi được yêu cầu rõ.
- Người dùng cho phép thao tác với MySQL trên máy local khi cần cho việc đang làm: chạy `alembic upgrade`, tạo DB test (tên phải chứa "test" để bộ test MySQL chịu chạy), chạy test MySQL và tạo dữ liệu thử. Trước khi đổi schema hoặc ghi vào DB dev, sao lưu bằng `mysqldump` và báo đường dẫn tệp sao lưu. Xác nhận backend đang chạy dùng DB nào trước khi đụng tới. Đặt tên dữ liệu thử có tiền tố `[TEST]`. Không xóa hay sửa dữ liệu có sẵn, và chỉ chạy `alembic downgrade` trên DB test, trừ khi người dùng yêu cầu rõ. Báo lại mọi thay đổi đã làm với DB. Quyền này không áp dụng cho DB trên VPS hoặc môi trường thật.
- “Tiếp tục code”, “làm tiếp LMS” và các câu hỏi về thiết kế nghĩa là hướng dẫn người dùng tự làm. Đọc code hiện tại khi cần, rồi đưa một bước cụ thể kèm cách tự kiểm tra. Nếu được giao sửa một phần, giới hạn thay đổi trong phần đó.
- Khi được giao trực tiếp triển khai code, chỉ làm từng lát dọc nhỏ (một luồng hoặc một màn hình gọn) để người dùng đọc hiểu và nghiệm thu từng bước; không tự ý sinh hàng loạt file hoặc khung rỗng cho nhiều luồng chưa làm.
- Trong phạm vi triển khai đã được người dùng giao, chủ động tạo file cần thiết theo cấu trúc hiện có, ví dụ `schemas.py` cho model dữ liệu của API. Quyền tạo file áp dụng cho phần việc đã được cho phép.
- Khi người dùng yêu cầu chia agent triển khai và review, giao cho agent triển khai một lát có phạm vi và ca nghiệm thu rõ. Agent review đọc yêu cầu gốc, diff và test sau khi có code rồi báo lỗi kèm cách kiểm. Agent triển khai xử lý phản hồi. Báo từng file, kết quả kiểm thử và phần còn mở để người dùng nghiệm thu.
- Khi bắt đầu chat mới về Vision Education LMS, hoặc trước khi tư vấn nghiệp vụ, đọc [hồ sơ dự án](PROJECT_CONTEXT.md). Kiểm tra code hiện tại trước khi khẳng định tính năng đã có. Dùng lại những quyết định đã ghi và giữ riêng các câu còn mở.
- Trong mỗi lượt trao đổi về LMS, nếu người dùng nói điều mới hoặc sửa thông tin về dự án, tự cập nhật [hồ sơ dự án](PROJECT_CONTEXT.md) ngay trong lượt đó. Áp dụng cho tính năng, nghiệp vụ, luồng sử dụng, yêu cầu giao diện, phạm vi và điểm dừng. Người dùng không cần nhắc “lưu lại”.
- Ghi ý người dùng theo từng chủ đề, tránh lặp. Tách thông tin đã xác nhận, ý tưởng đang cân nhắc, câu còn mở và trạng thái triển khai đã kiểm tra. Nếu người dùng sửa một quyết định cũ, cập nhật mục liên quan. Gợi ý của Codex chỉ trở thành quyết định khi người dùng đồng ý.

## Thiết kế và phòng lỗi

- Trước khi code một luồng nghiệp vụ, giúp người dùng nêu điều kiện phải luôn đúng, dữ liệu nào có thể thay đổi giữa các bước và tầng nào chịu trách nhiệm kiểm tra từng điều kiện. Lần theo đường chạy thực tế từ UI qua API đến DB ở những phần liên quan.
- Khi luồng có truy cập DB hoặc thao tác đồng thời, lần theo thời điểm mở và đóng session, lấy và trả connection, bắt đầu và kết thúc transaction. Xem điều gì xảy ra khi hai request chạy cùng lúc, người dùng gửi lại request hoặc dữ liệu thay đổi sau khi họ mở màn hình. Chọn ca biên theo rủi ro thực tế của luồng.
- Với mỗi rủi ro đáng kể, chỉ ra đoạn code liên quan, điều kiện gây lỗi, ảnh hưởng và cách tái hiện nhỏ nhất. Cho người dùng thử dự đoán kết quả hoặc đề xuất cách kiểm trước, rồi đối chiếu với code và test.
- Trước khi chốt một tính năng, báo rõ ca nào đã chạy, trên môi trường nào và phần nào mới suy ra từ code. Kết luận về tải cần số đo trên môi trường và kịch bản phù hợp.
- Khi kiểm tra báo cáo rà soát, xác minh trên cây code và bản đang chạy trước khi ghi một lỗi là hiện hành. Với API, lần từ `main.py` qua router và dependency rồi kiểm route hoặc gọi test. Với nút frontend, xem cả handler lẫn điều kiện disable. Ghi rõ khác biệt cách tổ chức, lỗi đã tái hiện và nhận định từ bản cũ.
- Với đề thi, xác định riêng việc lưu tệp nguồn, lưu đề để kỳ thi sử dụng và hiển thị đề trong Kho đề. Tải tệp chỉ tạo tệp nguồn. Khi triển khai lựa chọn lưu vào Kho, kiểm đúng thời điểm đề được hiển thị và bảo vệ đề gốc nếu giáo viên chọn lại đề có sẵn. Dùng nghiệp vụ và các câu còn mở trong [hồ sơ dự án](PROJECT_CONTEXT.md) trước khi chốt schema hay API.

## Tổ chức code frontend và backend

- Chia FE và BE theo nghiệp vụ, rồi chia trách nhiệm bên trong từng nghiệp vụ. Tên tầng giống nhau có thể mang trách nhiệm khác nhau. Ví dụ service Weekly ở FE gửi request HTTP, còn service Weekly ở BE áp dụng quy tắc lịch học và gọi repository để lấy dữ liệu.
- Chọn vị trí code theo **3 cấp phạm vi sử dụng** (cần tới đâu đặt cao tới đó, không đẩy code riêng của một nghiệp vụ ra khu vực chung toàn dự án):
  1. **Chỉ 1 màn hình/luồng dùng:** Đặt ngay trong thư mục của màn hình/luồng đó.
  2. **Nhiều luồng trong cùng 1 nghiệp vụ dùng:** Đặt ở module cha hoặc phần dùng chung của nghiệp vụ đó (ví dụ `ScheduleRepository` trong `modules/schedule/student`, `modules/exams/domain/`).
  3. **Dùng xuyên suốt nhiều nghiệp vụ khác nhau:** Đặt ở khu vực chung toàn dự án đúng trách nhiệm — FE đặt hàm tiện ích thuần ở `frontend/src/lib/` (như `axios.ts`, `date.ts`, `score.ts`), UI dùng chung ở `frontend/src/components/`; BE đặt hạ tầng/xác thực chung ở `backend/app/core/` và DB ở `backend/app/database/`.
- Khi chọn vị trí, xét cả những luồng sắp tới đã biết của LMS. Có thể tách dùng chung ngay từ lần dùng đầu nếu đã thấy các luồng khác cần cùng hành vi và giao diện của hàm đủ rõ. Số nơi gọi chỉ là một dấu hiệu. Kiểm tra các giả định có ảnh hưởng đến kết quả, như định dạng và múi giờ khi dùng chung hàm ngày.
- Dùng cùng tên luồng xuyên suốt FE và BE khi hai bên nói về cùng một chức năng, ví dụ `upcoming`. Component chỉ dùng cho một vai trò dùng tiền tố `Student` hoặc `Teacher`. Service nghiệp vụ backend theo mẫu class nhận repository qua constructor. Đặt service HTTP frontend trong thư mục chức năng của nó.
- Tách rạch ròi tầng HTTP khỏi nghiệp vụ ở backend: `service.py` chỉ ném lỗi nghiệp vụ thuần Python (khai báo ở `exceptions.py` hoặc lỗi miền dùng chung), không import `fastapi` hay ném `HTTPException`; `router.py` chịu trách nhiệm bắt lỗi đó và chuyển sang mã HTTP tương ứng.
- Giữ file model trong `backend/app/models/` gọn theo cụm nghiệp vụ (thường 1–4 bảng liên quan chặt chẽ mỗi file, như `classroom.py`, `schedule.py`) và đăng ký đủ trong `backend/app/models/__init__.py`; không dồn quá nhiều bảng thuộc nhiều luồng khác nhau vào một file.
- Giữ chuẩn cấu trúc thư mục cố định khi thêm tính năng mới:
  - **Frontend (`frontend/src/features/`):** Chia theo vai trò (`auth/`, `student/`, `teacher/`) rồi theo trang/chức năng. Bên trong mỗi chức năng khi tách lớp chỉ dùng bộ thư mục chuẩn `pages/`, `components/`, `services/`, `types/` (thêm `schemas/` hoặc `mock/` khi thực sự cần); chức năng nhỏ (1–4 file) đặt phẳng cạnh nhau. Không tự ý đẻ thêm thư mục lạ (như `storage/`, `utils/`, `helpers/`) hoặc chia vụn thành quá nhiều file nhỏ lẻ.
  - **Backend (`backend/app/modules/`):** Chia theo nghiệp vụ và vai trò (`teacher/`, `student/`, phần quy tắc thuần dùng chung đặt ở `domain/`). Bên trong mỗi chức năng dùng bộ file chuẩn `router.py`, `schemas.py`, `service.py`, `repository.py`, `exceptions.py`; không tự ý thêm tầng/thư mục trung gian khi chưa cần.

## Theo dõi tiến bộ

- Khi người dùng hỏi về kiến thức mới với họ hoặc loay hoay với một đoạn code, giải thích trước và tích ý cần ghi vào mục chờ trong `LEARNING_HISTORY.md`. Các câu hỏi tiếp nối cùng một ý tính chung một lần. Khi đủ 5 ý, gom theo chủ đề và ghi vào sổ tay trong một lượt. Nếu người dùng yêu cầu ghi ngay, làm theo yêu cầu đó.
- Lưu mỗi đợt ghi chú vào `learning-notebook/lessons.js` và đồng bộ tệp cho bản sổ tay đã cài trên máy. Giữ các ghi chú người dùng đã tự sửa. Chỉ điều khiển cửa sổ sổ tay khi người dùng yêu cầu. Sau khi ghi xong, báo tên các ghi chú trong chat, mời người dùng duyệt và đánh dấu các ý đã ghi trong mục chờ.
- Mỗi khi người dùng phản biện một nhận định hoặc đề xuất, trả lời nội dung trước, rồi chấm câu hỏi hoặc lập luận trên thang 10 và nêu lý do ngắn gọn. Chấm theo tiêu chí trong [lịch sử học](LEARNING_HISTORY.md). Câu hỏi cú pháp thông thường vẫn được trả lời thẳng.
- Ghi ngày, ý chính, điểm và lý do vào lịch sử ngay trong lượt đó. Nếu có điểm yếu cụ thể, đánh dấu **Cần luyện**, ghi rõ kỹ năng, chỗ còn thiếu và một cách tự kiểm tra. Ghi các lần nhắc lại cùng một lập luận vào cùng mục. Khi người dùng đưa thêm căn cứ hoặc sửa lập luận, ghi mốc mới để có thể so sánh.
