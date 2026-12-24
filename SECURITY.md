# Báo cáo bảo mật

Nếu bạn thấy dữ liệu của lớp khác, đáp án chưa công bố hoặc một thao tác vượt quyền, hãy dừng ngay ở dấu hiệu đầu tiên. Không mở thêm hồ sơ để kiểm tra mức độ ảnh hưởng.

## Gửi thông tin riêng

1. Vào [Security của Vision Education LMS](https://github.com/vuxgiakhanh-source/vision-education-lms/security). Nếu có nút **Report a vulnerability**, dùng [biểu mẫu riêng tư](https://github.com/vuxgiakhanh-source/vision-education-lms/security/advisories/new).
2. Nếu biểu mẫu không khả dụng, liên hệ trực tiếp quản trị viên trung tâm qua kênh nội bộ. Nếu chưa có kênh liên hệ, chỉ yêu cầu người quản lý repo cung cấp cách trao đổi riêng. Giữ kín mọi chi tiết sự cố.
3. Nếu đang dùng tài khoản thật, báo quản trị viên thời điểm xảy ra sự cố và yêu cầu kiểm tra phiên đăng nhập liên quan.

Không đăng thông tin sự cố trong Issue, pull request, bình luận hoặc tệp đính kèm công khai.

## Nội dung cần gửi

- Phiên bản hoặc mã commit nếu biết, thời điểm kèm múi giờ và môi trường xảy ra sự cố.
- Vai trò đang sử dụng, màn hình liên quan, quyền dự kiến và hành vi đã quan sát.
- Ảnh hưởng có thể có đến quyền truy cập, bài thi, điểm, học phí hoặc thông tin cá nhân.
- Các bước tối thiểu với dữ liệu giả lập nếu đã có sẵn. Không cần thử lại trên hệ thống thật.

Loại bỏ họ tên, số điện thoại, mã học sinh, đề thi thật, cookie, token, mật khẩu và chuỗi kết nối. Không gửi nguyên tệp `.env`, bản sao cơ sở dữ liệu hoặc nhật ký mạng.

## Dành cho người xử lý

Xác nhận báo cáo qua kênh riêng, giới hạn người tiếp cận và kiểm tra bằng tài khoản thử. Đánh giá cả các lớp và vai trò lân cận. Thêm kiểm thử hồi quy với dữ liệu giả lập, xác minh bản sửa trên môi trường tách biệt rồi phối hợp phát hành. Chỉ công bố chi tiết sau khi đã đánh giá nguy cơ đối với các hệ thống đang sử dụng.

[Xem hướng dẫn đóng góp](CONTRIBUTING.md)
y