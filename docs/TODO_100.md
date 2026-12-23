# TODO tới 100% · phần cột Codex do Claude nhận (24/12/2026)

Phạm vi: các mục cột Codex trong bảng "Chia việc Claude và Codex tới 100%" của PROJECT_CONTEXT.md, bỏ GĐ4 (giao diện). Mỗi mục: kiểm mã hiện tại trước; đã có thì ghi căn cứ (test hoặc chỗ mã), chưa có thì làm lát nhỏ có test rồi commit riêng.

## GĐ0 · GĐ2

- [x] GĐ0 chia commit và push (đã push fa8b05b, phát hành rt62)
- [x] P08 / lát 5.1 chuyển học sinh thành trợ giảng (commit 8c960a4)

## GĐ1 · lỗi sai dữ liệu

- [x] B04 lớp đã kết thúc không tự tăng sĩ số lịch sử (7743f64)
- [x] B05 phần trả lương: gửi lại đúng yêu cầu vừa lưu nhận kết quả cũ, không 409 (053b44f)
- [x] B06 ân hạn 30 giây không cho sửa đáp án; bài làm từ chối mã câu, lựa chọn không tồn tại (Claude chọn giữ máy chủ như cũ, xem PROJECT_CONTEXT: FE đã khóa nhập lúc hết giờ ở useStudentAttempt.setAnswer; máy chấm bỏ qua mã lạ, test_unknown_question_ids_in_answers_are_ignored)
- [x] B07 tên tệp tải lên bỏ ký tự ẩn, không giả đuôi tệp (commit 4a3c275)
- [x] B08 đổi khối tài liệu qua API bỏ buổi và chủ đề cũ (commit 4a3c275)
- [x] B10 sửa phiếu thu vượt: cho lưu, hiện "Thu thừa X đ" (commit a62acec)
- [x] B11 cấp lượt mới không làm khuất điểm lượt đã nộp; kỳ đã hủy không sửa được đáp án (8d74627 nút Gắn chủ đề khóa khi đã hủy; Sửa đáp án đã khóa sẵn ở FE và API. Claude chọn giữ quy tắc lượt hiện hành, xem PROJECT_CONTEXT)
- [x] B12 đề tạo từ Ngân hàng câu hỏi phải có Khối và Loại đề trước khi vào Kho (Claude chọn giữ, xem PROJECT_CONTEXT; phát hành vẫn bắt buộc nhãn: test_new_bank_paper_requires_labels_and_reuse_preserves_them)
- [x] B14 học sinh khối 11 không nhận cây thư mục khối 12 (5109059: mọi học sinh thấy toàn bộ cây và tài liệu)
- [x] B15 giữ 10 lần sai / 60 giây theo tài khoản (người dùng chốt, không đổi mã)

## GĐ3 · sửa, đính chính, khôi phục

- [x] 2.3 đổi tên và ẩn đề trong Kho, đề đã giao vẫn dùng được (aaffa5d)
- [x] 2.4 chỉnh câu trong đề (dùng lại màn duyệt đề), bảo toàn đề đã có lượt làm (640f375: lưu thành đề mới, đề cũ giữ nguyên; đề ghép từ Ngân hàng không có tệp gốc nên chưa có nút)
- [x] 3.1 sửa thông tin kỳ thi, khóa theo trạng thái (c74a628)
- [x] 3.2 gỡ học sinh giao nhầm, kiểm lượt làm ngay khi lưu (c74a628)
- [x] 3.3 đổi hạn bài tập, xử lý bài đã nộp và thông báo (3d02afb: bài tập hạn cố định; bài theo buổi học tự theo lịch)
- [x] 3.4 sửa nhãn đề cá nhân (tự luyện), không tác động đề người khác (667018c)
- [x] 3.5 sửa đề ghép, không mất kết quả cũ (7d7d8d6)
- [x] Xử lý khoản lương trả dư (fc4874a: hiện Trả dư, nút Điều chỉnh ghi đã trả về đúng số phải trả, nhật ký giữ số cũ)
- [x] Mọi học sinh thấy toàn bộ tài liệu (5109059)
- [x] Nút "Lấy lại" phòng thi: chuyển lượt thi sang máy đang dùng, máy kia khóa nhập (nút "Tiếp tục trên thiết bị này" có sẵn; fff0c33 máy cũ khóa ngay qua hạn giờ thay vì chờ lần lưu kế tiếp)
- [x] Phiếu đáp án tự lập từ PDF — đã có trong mã (gợi ý từ bộ đọc, bù câu sót ≤3, chọn đề khi PDF nhiều đề, sửa phần/loại/số câu); thêm test tests/pdfWorksheet.test.cjs

## GĐ5 · nghiệm thu vận hành

- [x] 1.4 tài chính: nghỉ học khi còn nợ hoặc đóng thừa; sửa điểm danh tháng đã thu đủ; đổi đơn giá hồi tố; chuyển lớp giữa tháng — 8e2f433 (mã sẵn đúng, thêm test)
- [x] Mất mạng ngay sau khi bấm lưu hoặc thu tiền (gửi lại không ghi hai lần) — đã có: phiếu thu/điều chỉnh/sửa phiếu dùng client_key (FE giữ cùng mã khi nội dung không đổi), lương B05 053b44f, đề lưu theo client_key; test gửi lại 204 trong test_teacher_attendance/test_admin/test_assistant_shifts
- [x] Tiến trình nền chốt bài hết giờ luôn chạy, có kiểm khi dừng — cảnh báo "Mất tín hiệu từ Sweeper" sau ngưỡng cài đặt, test mới; phòng thi tự bỏ lượt quá hạn khi sweeper chậm; container chạy lại theo restart policy (kiểm khi deploy rt63)
- [x] Sao lưu và khôi phục từ bản gần nhất — VPS: pre-rt62 (44/44 bảng OK) và pre-rt63-20261223T213310Z (56/56 bảng OK, 202 tài khoản khớp DB đang chạy, 22 tệp đề, SHA-256 khớp) khôi phục vào MySQL 8.4.13 tách mạng rồi gỡ

## GĐ6 · phát hành

- [x] Migration trên DB thử, triển khai VPS bản cuối — không có migration mới (head c3e8f1a2b9d4 ở DB thử, production và image); rt63 commit 9ad198c, BUILD_ID SptSh3rcS3exko_ea7OkZ, 22 trang đúng build, 8 API cần đăng nhập trả 401, sweeper chạy
- [x] Đo tải 500 học sinh (chỉ trên môi trường tách riêng, không chạy tải lên production) — local 24/12: 500 người ảo, 9.000 yêu cầu đọc, 1 lỗi phía máy gửi; số đo VPS tách riêng 500 học sinh thi/nộp đã có từ rt55–rt57. Không chạy tải lên production

## Bổ sung đêm 24/12 · kiểm tra kỹ thuật

- [x] Audit bảo mật: bandit (Python), npm audit --omit=dev (ghi CVE nghiêm trọng, không nâng major làm vỡ build) — xem "Kết quả audit 24/12"; 2deeb81
- [x] Rà endpoint mới/đã sửa về phân quyền chéo vai trò và lớp (IDOR) — 7d5370a
- [x] Rà upload/thay tệp: path traversal, đuôi, dung lượng, chữ ký — không lỗi, xem "Kết quả audit 24/12"
- [x] Rà XSS ở HTML/KaTeX/docx-preview; cờ cookie (HttpOnly/Secure/SameSite); CORS không wildcard — không lỗi; cờ Secure kiểm lại trên HTTPS khi deploy
- [x] Rà các chỗ `except Exception` xem có nuốt lỗi nghiệp vụ hoặc bảo mật — 46 chỗ, không nuốt lỗi nghiệp vụ/quyền
- [x] Nginx thật trên VPS: đồng bộ security headers vào config đang phục vụ khi deploy rt63, nginx -t trước reload, curl -I kiểm header trên HTTPS thật, PDF/docx-preview không vỡ — 5 header có trên trang, API, tài nguyên tĩnh; worker PDF trả application/javascript nên nosniff không chặn; iframe chỉ dùng srcDoc/blob
- [x] README.md: badge GitHub Actions CI, số liệu quy mô ẩn danh, 1–2 ví dụ sự cố/ca biên đã xử lý — README có badge, mục Quy mô, 3 sự cố/ca biên
- [x] Load test tối thiểu trên local/staging (không bắn vào production), ghi số đo vào PROJECT_CONTEXT.md — 500 người ảo/200 đồng thời: 9.000 yêu cầu, 1 lỗi, p95 4.662 ms, max 14.121 ms (máy dev Windows)
- [x] Liệt kê file lệch chuẩn AGENTS.md hoặc dài hơn 500 dòng (cuối tệp này); báo cáo các mục nặng trong docs/ (không xóa)

## Kết quả audit 24/12

- **npm audit --omit=dev** (trước): 4 cao, 1 thấp. Đã nâng trong cùng major: axios 1.19.0→1.23.0, follow-redirects 1.16.0→1.16.3, source-map-js 1.2.1→1.3.0, zod 4.4.3→4.6.7 (commit 2deeb81; tsc, 36 test Node qua). Còn **katex 0.16.22 mức thấp** (vượt `trust` khi trang đã bị prototype pollution sẵn); bản sửa là 0.19 (major) nên chưa nâng. Trang dùng `trust: false`, không có đường gây prototype pollution đã biết.
- **bandit** (28.986 dòng app + scripts): 0 cao, 4 trung bình, 19 thấp. Trung bình: B314 ElementTree ở 3 chỗ đọc XML Word (tệp đã qua `open_docx_parts`: chặn DOCTYPE/ENTITY, zip bomb, giới hạn dung lượng; chỉ giáo viên/trợ giảng tải lên), B108 `/dev/shm` (tmpfs riêng của container API, chỉ số đếm ẩn danh). Thấp: assert, subprocess dạng danh sách không shell (LibreOffice), `random` cho Retry-After/jitter, mật khẩu khởi tạo học sinh "1" (bắt đổi ở lần đăng nhập đầu, quyết định có sẵn).
- **IDOR**: đổi tên/ẩn đề Kho lọc `created_by`; sửa thông tin, gỡ học sinh, đổi hạn bài tập qua `get_owned_exam`; nhãn và bộ câu tự luyện lọc theo học sinh (người khác 404); lương chỉ giáo viên (`require_finance_access`). Thêm test chéo giáo viên khác/học sinh (7d5370a).
- **Upload**: tài liệu và đề nguồn lưu theo tên máy chủ đặt (`upload_id`/thư mục tạm), bỏ ký tự ẩn, chặn `\ / : * ? " < > |`; kiểm chữ ký nội dung theo đuôi (PDF/Office/ảnh), giới hạn dung lượng khi stream, đề Word kiểm zip bomb, số phần, DOCTYPE/ENTITY; Nginx giới hạn 55 MiB.
- **XSS**: KaTeX `trust: false`; docx-preview dựng trong document tách rời, bỏ mọi `href`, hiện trong iframe `sandbox` không có `allow-scripts` kèm CSP `default-src 'none'`. Không có `dangerouslySetInnerHTML` nào khác.
- **Cookie/CORS**: refresh cookie HttpOnly, SameSite=Lax, Secure khi production; `ALLOWED_ORIGINS` bắt buộc và từ chối `*` khi gửi cookie.
- **except Exception (46 chỗ)**: phần lớn rollback rồi ném lại; sweeper ghi log và bật cờ lỗi để admin thấy cảnh báo; bộ đọc PDF/Word/Excel đổi lỗi thành "không đọc được tệp". Nhật ký thao tác admin lỗi thì ghi log lỗi nhưng không hủy thao tác đã ghi (chủ ý, thao tác đã commit).

## Tệp dài hơn 500 dòng và lệch chuẩn (24/12, chưa refactor)

Tệp mã theo dõi trong git dài hơn 500 dòng (22 tệp):

- frontend/src/features/teacher/materials/components/TeacherBank.module.css — 1161 dòng
- backend/app/modules/exams/teacher/imports/readers/docx_reader.py — 991 dòng
- frontend/src/features/teacher/finance/TeacherFinance.module.css — 929 dòng
- backend/app/modules/practice/student/service.py — 918 dòng
- frontend/src/features/student/practice/StudentPracticeLibrary.tsx — 847 dòng
- frontend/src/features/student/practice/StudentPractice.module.css — 828 dòng
- frontend/src/features/teacher/exams/overview/pages/TeacherExamOverview.css — 825 dòng
- backend/app/modules/exams/teacher/monitor/service.py — 819 dòng
- frontend/src/features/teacher/exams/create_exam/pages/TeacherCreateExamPage.css — 808 dòng
- frontend/src/features/teacher/exams/imports/review/components/TeacherExamReview.css — 729 dòng
- backend/app/modules/classes/teacher/attendance/service.py — 716 dòng
- frontend/src/features/teacher/materials/components/TeacherQuestionBank.tsx — 715 dòng
- backend/app/modules/exams/attempts/service.py — 709 dòng
- frontend/src/features/admin/pages/Accounts.tsx — 686 dòng
- frontend/src/features/admin/pages/operations.css — 617 dòng
- frontend/src/features/teacher/materials/TeacherMaterials.module.css — 595 dòng
- backend/app/modules/classes/teacher/overview/service.py — 590 dòng
- frontend/src/features/teacher/finance/pages/TeacherFinancePage.tsx — 581 dòng
- backend/app/modules/exams/teacher/imports/readers/pdf_reader.py — 547 dòng
- backend/app/modules/exams/teacher/monitor/repository.py — 546 dòng
- frontend/src/features/admin/pages/admin-screens.css — 531 dòng
- backend/app/modules/exams/student/room/router.py — 507 dòng

Lệch chuẩn cấu trúc:

- Frontend: không có thư mục cấm (`utils/`, `helpers/`, `storage/`…) trong `features/`. Các CSS dài ở trên là CSS cũ (global `.css` và `.module.css`) nằm trong danh sách chưa migrate.
- Backend: 18 tệp ngoài bộ chuẩn `router/schemas/service/repository/exceptions` và ngoài `domain/`, `readers/`: classes/teacher/access.py, classes/teacher/attendance/export.py, classes/teacher/reports/export.py, dashboard/student/live_reads.py, exams/attempts/token.py, exams/homework.py, exams/http_errors.py, exams/source_files/{docx_images, docx_preview, libreoffice, responses, safety}.py, exams/student/room/lobby_pdf.py, notifications/{student, teacher}.py, practice/student/preview.py, schedule/student/transfer_batch.py, students/teacher/attention.py. Phần lớn là bộ chuyển đổi tệp, xuất Excel hoặc quy tắc dùng chung trong một nghiệp vụ; khi refactor nên xét chuyển quy tắc thuần vào `domain/`.
- `exams/student/room/router.py` (507 dòng) chứa cả gom nộp bài theo lô; có thể tách phần lô sang service khi refactor.

## Mục nặng trong docs/ (không xóa)

- docs/ khoảng 16 MB, trong đó docs/history khoảng 15 MB (chưa commit): `claude-code-session-1777c79f.jsonl` 14,8 MB (bản ghi phiên làm việc), `claude-code-conversation-2026-11-24.md` 272 KB và 6 script nhỏ.
- docs/planning 600 KB: `Ke-hoach-Phong-thi-ao.pdf` 484 KB và bản `.docx` 60 KB (đã commit).
- Gợi ý (chưa làm): giữ docs/history ngoài git hoặc nén riêng; tệp jsonl có thể chứa nội dung trao đổi riêng tư nên không nên commit.

