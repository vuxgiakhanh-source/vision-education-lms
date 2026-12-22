# Kế hoạch tối ưu Vision Education LMS

**Mốc so sánh** rt57, commit `f30c6f6`, ngày 22/12/2026. **Phạm vi** học sinh, giáo viên, trợ giảng, Admin và vận hành VPS. Các chỉ tiêu bên dưới là mục tiêu đề xuất, chưa phải cam kết chất lượng hay kết quả đã đạt.

## Kết quả thử nghiệm ngày 22/12/2026

### QA61 · Đăng nhập và mở phòng thi

Pod thử tách khỏi production trên cùng VPS 4 vCPU. Bộ phát tải Node chạy cùng máy, dùng 500 tài khoản, 40 câu, PDF 20.744 byte. Đo thời gian từ phía bộ phát tải, gồm cả phần chờ trả dữ liệu. Đơn vị trong bảng là mili giây. Mỗi lượt thi có 500 học sinh, hai luồng SSE mỗi em, một đợt lưu và một đợt nộp đồng loạt.

| Kịch bản | P95 mở | P95 lưu | P95 nộp |
| --- | ---: | ---: | ---: |
| Mở HTTP/2 mới, SSE tài khoản đi trước, trước đổi thứ tự router | 3.170 | 1.444 | 990 |
| Như trên sau đổi thứ tự router | 2.739 | 1.443 | 824 |
| Ưu tiên mở bài, ba lượt trước sắp xếp mã | 1.902–1.992 | 1.389–1.461 | 744–816 |
| Đề đã tải mã hóa ở sảnh | 1.176 | 1.291 | 838 |
| Hai lượt kiểm tra giữa đợt sắp xếp mã | 1.900–2.005 | 1.562–1.573 | 782–824 |
| Ba lượt cuối, mở HTTP/2 mới và ưu tiên mở bài | 1.765–1.966 | 1.402–1.521 | 782–831 |

Ba lượt cuối mô phỏng trình tự của client khi yêu cầu bắt đầu đang chờ và kết nối thông báo cần mở mới. Nếu SSE đã khởi tạo trước đó, ứng dụng giữ kết nối. Một biến thể chèn thêm thời gian chờ ngẫu nhiên cho kết quả tới 2.151 ms và đã bị loại. Tổng cộng 16 lượt gồm các đối chứng và biến thể, 8.000 bài đã nộp. Mỗi lượt có 500 học sinh riêng, 500 mã biên nhận riêng, 500 bộ đáp án khớp từng câu và cùng đạt 5/10. Thời gian hiển thị câu đầu trên 500 thiết bị thật chưa được đo.

Đăng nhập mới dùng mật khẩu và ghi nhớ phiên. Với máy chủ không cấu hình thư mục giới hạn liên tiến trình, client gửi `Prefer: wait=24` được chờ tối đa 24 giây trong hàng 72 chỗ mỗi worker, timeout phía web là 30 giây. Client cũ vẫn chờ tối đa 11 giây. Không đổi số lượt bcrypt đang xử lý hoặc chi phí băm. Lượt cuối có 308 em vào được ngay lần đầu, 247 phản hồi 503 được thử lại, 500 em vào được trong tối đa 32.683 ms, P95 31.481 ms. QA60 dùng 649 lượt thử lại, P95 32.639 ms. Với 500 phiên đã nhớ, khôi phục phiên P95 1.455 ms.

Tám lần đo xác minh mật khẩu riêng lẻ dùng trung bình khoảng 229 ms CPU/lần. Với 4 vCPU dành toàn bộ cho bcrypt, 475 lượt tương ứng khoảng 27,2 giây trong điều kiện lý tưởng. Khi tổ chức thi nên cho học sinh đăng nhập trước giờ mở và vào sảnh. Cần đo lại trên cấu hình nhiều vCPU hơn nếu muốn rút ngắn đáng kể thời gian đăng nhập mới cùng lúc.

Production tiếp tục chạy rt57. Đã sửa ACL dữ liệu đề trên VPS, chưa phát hành bản tối ưu. Khi phục hồi, xác nhận UID worker và điểm gắn volume trước khi áp dụng `podman unshare sh deploy/exam-access.sh "$mountpoint" "$uid"`. Lưu ACL cũ trước khi chạy và kiểm bằng cách đọc đúng tên tệp đã biết. Không cần cấp quyền liệt kê thư mục. Giữ mount Nginx chỉ đọc và đường dẫn internal.

Lượt dài dùng API thử e13ed4ab8457, web rt57. Cùng cách đo như mục 2. Bảng ghi P95 phần HTTP theo mili giây, CPU đo toàn VPS. Mỗi bản một lượt 15 phút nên khác biệt nhỏ có thể nằm trong dao động tải.

| Phép đo | rt57 | Bản thử |
|---|---:|---:|
| Vào phòng | 4.925 | 3.316 |
| PDF | 3.974 | 2.226 |
| Lưu đồng loạt | 1.687 | 1.634 |
| Lưu trong giờ | 27 | 22 |
| Lưu chung | 36 | 25 |
| Nộp | 5.068 | 2.357 |
| CPU trung bình trong giờ | 31,77% | 31,28% |
| CPU P95 trong giờ | 60,69% | 54,31% |
| RAM đỉnh GiB | 5,553 | 5,401 |

- Kiểm được 500 biên nhận riêng, 20.000 đáp án đúng nội dung, 500 điểm 5/10, 500 lịch sử chấm. Đủ 500 nhật ký bắt đầu và 500 nhật ký nộp có mã truy vết riêng. 182/182 lần kiểm tra production trả 200. Không lỗi HTTP trong bài thi. Đỉnh vào phòng 100% CPU và nộp 99%. MySQL tối đa 62/151 kết nối. Đã phục hồi bản sao DB thử và tệp, kiểm checksum, so lại đáp án và biên nhận, UID 101 đọc được PDF đã khôi phục.
- Bản dựng bổ sung API 0eed07666a61 và web 4cd511d88132. Chạy 3 lượt ngắn mỗi mức 50, 200, 500 với hai SSE từ đầu, mỗi học sinh lưu một lần, gửi đủ bài khi nộp. Đối soát 2.250 bài, 90.000 đáp án, không sai điểm. Mức 500 có P95 vào 3,235–3,979 giây và nộp 1,686–1,755 giây. Chromium 360 px mở từ sảnh đến canvas 515 ms trong một lượt, chọn khi offline và nộp lại thành công. Kiểm bảy màn Admin tại 5 độ rộng từ 320 đến 1920 px.
- Đăng nhập riêng 500 tài khoản với ghi nhớ phiên, tất cả thành công sau tổng cộng 1.569 yêu cầu, gồm 1.069 lần 503 được thử lại. P95 32,843 giây. Không giảm chi phí băm hay bỏ giới hạn. Nên đăng nhập trước giờ thi. Kiểm thêm thông báo chờ trên web sau cùng.
- Để đo chi tiết nhóm yêu cầu ở QA, đặt `VISION_WORK_METRICS=1` trước khi khởi động API. Thời gian đợi worker, thời gian SQL và số lần lấy kết nối thuộc cả nhóm, không cộng lại theo số người dùng. `app_bytes` chỉ gồm phần thân do ứng dụng gửi, xem số byte PDF thực ở Nginx.
- Chưa đạt P95 mở và nộp ≤ 2 giây ở lượt dài. Chưa chạy 90–120 phút, 24 giờ, máy phát tải bên ngoài, kiểm thiết bị vật lý, đề lớn nhiều định dạng, kiểm thử lỗi hạ tầng và các ca hỗn hợp đầy đủ. Chưa đủ căn cứ chốt năng lực 4 vCPU hoặc chuẩn hóa cấu trúc hàng loạt.

## 1. Thứ tự quyết định

1. Giải quyết rủi ro học sinh không mở được đề. Tệp được API cho phép vẫn có thể bị Nginx trả 403. Hoàn tất cả kiểm tra cho phép và từ chối trên tệp mới trước khi mở thi thật.
2. Bảo đảm bài được ghi đúng một lần, đúng phiên bản khi trùng yêu cầu, đổi thiết bị, mất mạng và hết giờ. Chỉ tối ưu khi đã có bài kiểm thử hồi quy bảo vệ luồng đó.
3. Đo lại đỉnh vào phòng, đồng bộ và nộp bài, giảm việc lặp tại API và MySQL. So chi phí trình duyệt với máy chủ. Chưa có căn cứ nâng RAM.
4. Tối ưu chuyển màn và tác vụ thường ngày theo thứ tự tần suất, thời gian chờ và mức ảnh hưởng. Giữ thiết kế đã duyệt.
5. Nghiệm thu với tải thực tế từ bên ngoài VPS rồi quyết định có cần thêm CPU.

## 2. Mốc đo và mục tiêu

Môi trường thử cô lập trên cùng VPS 4 vCPU, 22,4 GiB RAM, MySQL 8.4, Nginx, 4 worker API, Sweeper. Dùng phiên có sẵn cho 500 học sinh, cùng kỳ thi 40 câu, PDF 20.744 byte, bỏ qua tải trước ở sảnh. Mỗi học sinh đổi đáp án và lưu 60 lần trong 15 phút, sau đó cùng nộp. SSE đồng hồ thi có từ đầu, SSE tài khoản thêm sau khoảng 5 phút. Admin dùng Chromium thật. Chi phí tạo tải và production cùng nằm trong số đo toàn máy.

| rt57 · Lượt chạy lại sau sửa quyền ở môi trường thử | Kết quả |
|---|---|
| 500 yêu cầu vào thi cùng lúc | CPU đỉnh 100%, P95 bắt đầu 4,93 giây. P95 mở PDF riêng 3,97 giây, không cộng hai P95. |
| 15 phút trong phòng | CPU trung bình 31,77%, RAM đỉnh toàn bài 5,55 GiB. Có thêm chi phí tạo tải ngay trên VPS. |
| 30.000 lần lưu | P95 36 ms, cao nhất 1.746 ms. Lượt lưu đầu cùng lúc, các lượt sau giãn theo học sinh. |
| 500 lượt nộp cùng lúc | P95 5,07 giây, cao nhất 5,34 giây. CPU đỉnh 99,75%. |
| Đối soát | Đủ 500 bài, 500 biên nhận riêng, 20.000 đáp án đúng với dữ liệu đã gửi. Điểm kỳ vọng 5/10 ở cả 500 bài. MySQL tối đa 62/151 kết nối. |

**Giới hạn tại mốc rt57 trước khi sửa ACL** Lượt đầu 500 tệp PDF trả 403 vì worker Nginx thiếu quyền đi qua thư mục. Chỉ cấp thêm quyền ở môi trường thử rồi tạo lại DB thử để đo. Trên production đã kiểm tra worker không thể vào thư mục gốc của volume. Chưa dùng tài khoản thật thi và chưa thay quyền production.

| Phép đo | Mục tiêu nghiệm thu đề xuất | Cách kiểm |
|---|---|---|
| Mở bài | P95 API bắt đầu ≤ 2 giây. P95 từ nhấn vào đến hiện câu đầu ≤ 4 giây với đề chuẩn ở sảnh đã tải trước | Đo riêng mở trực tiếp, sảnh đã sẵn sàng và sảnh tải dở. Ghi mốc ở trình duyệt và API. |
| Lưu, nộp | P95 lưu ≤ 500 ms khi đang làm, ≤ 2 giây khi lưu đồng loạt. P95 nộp ≤ 2 giây | Đếm từ lúc gửi tới khi nhận xong. Báo cả P99, số lần thử lại và yêu cầu không nhận phản hồi. |
| Độ đúng | Không mất đáp án, không lộ đề, không có biên nhận trùng, không ghi tiền hai lần | So dữ liệu đầu vào kỳ vọng với DB và dữ liệu mở lại. Một sai lệch cũng chặn phát hành. |
| Realtime | P95 từ commit tới giao diện hiển thị ≤ 2 giây khi mạng ổn. Kết nối lại và cập nhật bù ≤ 10 giây sau khi mạng trở lại | Gắn thời gian sự kiện và phiên bản. Đo riêng đổi quyền, gia hạn giờ thi, thu bài và chốt điểm. |
| Màn thường | Màn đã mở phản hồi ≤ 150 ms P95, dữ liệu mới ≤ 1 giây P95 với độ trễ mạng 80 ms | Tách thời gian hiện dữ liệu tạm, thời gian dữ liệu mới và thời gian thao tác được. |
| Hạ tầng | Không hết bộ nhớ, không hết kết nối, không lỗi 5xx trong bài chuẩn. P95 CPU khi làm bài dưới 75% | Theo dõi cả đỉnh theo giây, thời gian trên 90%, RAM khả dụng, swap, hàng đợi và tải công cụ đo. |

## 3. Các đợt triển khai

Mỗi dòng là một thay đổi nhỏ có thể kiểm và hoàn nguyên riêng. Đi từ trên xuống, dừng để sửa nếu sai nghiệp vụ. Phân biệt phát hiện đã tái hiện với giả thuyết cần đo.

| Ưu tiên | Luồng và vị trí kiểm | Công việc | Ca bắt buộc |
|---|---|---|---|
| P0.1 | Phát đề PDF · Nginx, volume, exams/source_files | Kiểm tra danh tính worker, quyền đi qua thư mục và quyền đọc tệp sau upload, chuyển đổi Word và khôi phục. Lưu quyền cũ, cấu hình tối thiểu có thể tái lập. Giữ đường dẫn nội bộ và API kiểm vé. | Học sinh hợp lệ đọc được. Khách, sai vé, sai tài khoản, sai kỳ thi và đường dẫn trực tiếp bị chặn. Kiểm lại sau tạo thư mục chủ mới. |
| P0.2 | Đo luồng thi · core/request_log, admin_metrics, database | Đo thời gian chờ worker, lấy kết nối, đọc/ghi SQL, tạo đề theo hạt giống, serialize, gửi file. Đếm số truy vấn và kích thước trả về. Log theo mã truy vết, không chứa vé, đáp án hay dữ liệu cá nhân. | Tái tạo đúng kịch bản gốc. Ghép thời gian phía máy khách, Nginx và API. Đo cả khi tắt công cụ bổ sung. |
| P0.3 | Vào thi · StudentExamLobby, studentExamRoomService, exams/student/room | Đã có tải trước PDF và gom yêu cầu trong 40 ms. So khi có và không có hai cơ chế này. Nếu dựng đề chiếm CPU, chỉ tái dùng phần chung bất biến theo phiên bản đề. Giữ thứ tự trộn riêng từng lượt, kiểm quyền trước khi trả dữ liệu. | Bấm đúp, hai thiết bị, 500 người cùng giờ, sửa đề trước phát hành, đề bị hủy, bản tải trước cũ. Không lộ nội dung trước giờ mở. |
| P0.4 | Lưu và nộp · useStudentAttempt, room/router, service, repository | Theo dõi luồng 15 giây và lần lưu khi thay đổi. Giữ một lần lưu đang chạy cho mỗi lượt. Kiểm epoch, base_version và trạng thái trong transaction. Giữ mã yêu cầu nộp khi gửi lại. Chỉ báo đã lưu sau commit. | Gói cũ đến muộn, hết giờ trùng nộp tay, ngắt sau commit, máy cũ ghi sau chuyển máy, gia hạn, tự nộp, khôi phục từ bản nháp. Đúng 500 lượt và 500 biên nhận. |
| P0.5 | SSE · useAttemptTiming, useLiveRevision, core/changes, core/realtime | Đo phân bố thời điểm mở lại của hai luồng. Thử giãn thời điểm xoay kết nối định kỳ, nối lại có giới hạn, đọc bù thay đổi ngay sau nối. Không làm chậm sự kiện thu bài hoặc thay quyền. Đo số lần đọc DB theo worker và kỳ thi. | Mất mạng 5–60 giây, chuyển tab, về nền, token hết hạn, thay vai trò. Kiểm SSE không giữ kết nối DB khi chờ. Sau khi đóng tab, lượt đăng ký về mức nền. |
| P0.6 | Đăng nhập, phân quyền, Admin | Đo riêng đăng nhập 500 người gồm băm mật khẩu và giới hạn đồng thời. Giữ giới hạn bảo vệ, có hướng dẫn thử lại. Đồng bộ quyền trợ giảng mặc nhiên trên DB mới và DB hiện tại. Kiểm tra cả đường API trực tiếp. | Tài khoản khóa, thu hồi phiên, chuyển người dùng, phiên cũ, không xem được Tài chính, chỉ Admin sửa hệ thống. |
| P1.1 | MySQL và API toàn dự án | Theo dõi truy vấn chậm, chờ khóa, deadlock, pool timeout, số query theo kích thước lớp. Dùng EXPLAIN trên DB thử trước khi thêm chỉ mục. Rút ngắn transaction, không chờ I/O tệp hay mạng trong lúc giữ khóa. | Tính tổng pool theo tất cả worker và Sweeper. Kiểm đồng thời đọc/ghi, rollback và trả connection khi lỗi. Không tăng pool chỉ vì CPU cao. |
| P1.2 | Học sinh · dashboard, lịch, tài liệu, tự luyện, điểm | Đo tải ban đầu, số GET lặp, tải phần nhìn thấy trước. Tách trình đọc PDF khỏi trang chủ. Tối ưu chuyển trang đề, hủy tải và giải phóng vùng nhớ khi đóng. | Điện thoại RAM thấp, 4G chậm, PDF quét, công thức, ảnh, Word nhiều trang. So đề nguồn, đề đã lưu, Kho đề và đề đã phát hành riêng. Không đưa đề hoặc đáp án riêng sang phiên khác. |
| P1.3 | Giáo viên và trợ giảng · lớp, học sinh, lịch, buổi học, điểm danh | Đo danh sách 500 hồ sơ và tải theo lớp, truy vấn theo nhóm khi cần. Tránh tải lại cả trang khi một dòng đổi. Gắn phiên bản cho thao tác có nguy cơ ghi đè. | Hai người điểm danh, chuyển ca, chuyển lớp, nghỉ học, hoãn buổi dây chuyền, nhập trùng, lịch giao ngày và khác múi giờ. So danh sách, lịch và điểm danh hai phía. |
| P1.4 | Tạo đề, giám sát, chấm và báo cáo | Phân tách công việc đọc tệp nặng nếu đo thấy tranh CPU với thi. Chỉ cập nhật các lượt thay đổi, phân trang báo cáo. Đối chiếu kết quả sau chấm lại. | Tải lại nguồn, dùng đề có sẵn, trộn đề, thu bài, duyệt nộp muộn, chốt/sửa điểm, xuất file. Đối chiếu đáp án và điểm theo đúng phiên bản. |
| P1.5 | Tài chính | Đo truy vấn theo tháng và lớp. Bảo vệ giao dịch bằng khóa, ràng buộc nghiệp vụ và mã yêu cầu trước khi tối ưu đọc tổng. Kiểm lại thông báo, xuất file, nhật ký. | Ghi trùng, sửa trên hai tab, học sinh chuyển lớp, kỳ trước còn nợ. Tổng chi tiết bằng tổng báo cáo. Trợ giảng không lấy được dữ liệu kể cả qua tìm kiếm. Quyền tài chính của chủ hệ thống còn cần chốt. |
| P1.6 | 7 màn Admin, chuông và tìm kiếm | Rà yêu cầu trùng khi đổi màn, giữ khung dùng chung, hủy phản hồi cũ. Thu gọn Cài đặt theo nghiệp vụ. Đồng bộ giới hạn file trên UI với API. Phân biệt dữ liệu cũ, mất SSE và không có dữ liệu. | Kiểm 320–1920 px, bàn phím, Safari iOS, Chrome Android, 125% Windows, 2 tab, nháp và xung đột. Kiểm quyền theo vai trò và đăng xuất. |
| P2 | Vận hành và phục hồi | Theo dõi lỗi mở PDF tại Nginx bên cạnh mã API, thời gian lưu/nộp, lần ghi cuối, MySQL, SSE và dung lượng. Tập phục hồi DB kèm tệp, đúng phiên bản mã và quyền đọc. | Cảnh báo có nguyên nhân và hành động. Thử mất worker, đầy dung lượng mô phỏng, DB chậm trên môi trường cô lập. Kiểm đủ ba bản rollback và khởi động thử bản tương thích. |

## 4. Quy trình đo trước và sau

- Lưu commit, ID image, cấu hình, kích thước đề, số tài khoản và dữ liệu đầu vào. So từng thay đổi độc lập. Mỗi kịch bản chạy ít nhất ba lần trên cùng cấu hình.
- Chạy 50 → 200 → 500 học sinh, sau đó thử riêng đợt 500 người bấm cùng lúc. Luôn bật cả hai luồng SSE ngay từ đầu trong bài nghiệm thu. So tải trước ở sảnh với vào thẳng và bao gồm thời gian render câu đầu.
- Dùng bộ tạo tải ngoài VPS qua đường HTTPS công khai đến môi trường thử riêng. Kết hợp trình duyệt thật và thiết bị vật lý. Đo với đề văn bản nhỏ, PDF ảnh nhiều trang, Word chuyển đổi, giới hạn tệp tối đa và dữ liệu lớp có lịch sử.
- Chạy trọn ca 90–120 phút, một đợt hỗn hợp có giáo viên điểm danh, chấm bài, học sinh tự luyện, Admin xem giám sát. Đo ổn định 24 giờ trước khi kết luận về rò bộ nhớ. Không tạo tải phá hoại trên production.
- Đối chiếu số học sinh, số lượt, từng câu trả lời, điểm, biên nhận, quyền và nhật ký sau mỗi lượt. Phân biệt dữ liệu đúng nhưng phản hồi chậm với dữ liệu chưa ghi.
- Giữ 4 vCPU nếu đạt ngưỡng. Nếu P95 vẫn vượt mục tiêu và CPU bão hòa sau khi tách bộ phát tải, thử 6–8 vCPU trên cùng kịch bản. Nếu thời gian chờ nằm ở MySQL, khóa, mạng hoặc trình đọc, xử lý đúng phần đó trước.

## 5. Phát hành và quay lui

Tách commit theo từng luồng. Chạy test đơn vị, tích hợp MySQL, trình duyệt và tải lại trên cùng image. Trước khi phát hành kiểm không có bài đang thi, sao lưu DB và tệp, xác minh checksum và thử phục hồi riêng. Ghi phiên bản schema tương thích. Triển khai ngoài giờ thi, theo dõi Nginx và API, kiểm lại theo bốn vai trò. Dừng phát hành nếu sai quyền, mất dữ liệu, trùng ghi hoặc không mở được đề. Khi quay lui giữ dữ liệu mới, dùng image tương thích và đối soát giao dịch phát sinh. Chỉ phục hồi DB thật theo phương án được duyệt để tránh ghi đè bài vừa nộp.
