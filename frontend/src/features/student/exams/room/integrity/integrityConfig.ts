// Cấu hình theo dõi tính nghiêm túc khi làm bài (rời màn hình, thoát toàn màn hình, mất mạng...).
// Đây là MẶC ĐỊNH TẠM vì người dùng chưa chốt; đổi ở đúng file này. Ngưỡng đánh dấu đỏ cho giáo viên nằm ở
// backend/app/modules/exams/domain/integrity.py. Số liệu chỉ để cô xem lại, không bao giờ tự trừ điểm hay khóa bài.

// Toàn màn hình KHÔNG bắt buộc: thoát ra chỉ hiện cảnh báo, không khóa bài.
export const FULLSCREEN_REQUIRED = false

// Mất tiêu điểm cửa sổ (bấm sang cửa sổ khác trên máy tính, không làm ẩn tab) cũng tính là rời màn hình.
// Lưu ý: nếu phòng thi nhúng iframe, bấm vào iframe cũng làm cửa sổ mất tiêu điểm và bị đếm nhầm.
export const COUNT_BLUR_AS_AWAY = true

// Rời ngắn hơn khoảng này không tính (thông báo hệ thống chớp qua, hộp gợi ý bàn phím...).
export const AWAY_MIN_MS = 500

// Tải lại hoặc đóng trang: trình duyệt báo "ẩn" rồi pagehide liền nhau. Lần "rời" mở chưa quá khoảng này lúc
// pagehide được coi là do tải lại, không tính.
export const UNLOAD_GRACE_MS = 1_000

// Sự kiện copy/paste/chuột phải cùng loại gửi dồn trong khoảng này chỉ ghi một lần.
export const CLIPBOARD_COALESCE_MS = 1_000

// Khớp MAX_EVENTS_PER_REQUEST ở backend/app/modules/exams/domain/monitor.py.
export const MAX_EVENTS_PER_REQUEST = 50
// Hàng đợi trên máy quá dài thì bỏ sự kiện cũ nhất; bộ đếm vẫn đúng vì đi theo nhịp lưu bài.
export const MAX_QUEUED_EVENTS = 500

// Nhịp gửi nhật ký sự kiện và thời gian chờ khi gửi lỗi (tăng dần tới mức trần).
export const FLUSH_INTERVAL_MS = 5_000
export const RETRY_BASE_MS = 2_000
export const RETRY_MAX_MS = 30_000

// Mốc tính số thứ tự sự kiện (xem nextSeq trong integrityTracker.ts). Cột client_seq là INT có dấu,
// đếm theo 1/10 giây từ mốc này đủ dùng khoảng 6 năm (tới giữa 2032) rồi phải đổi mốc hoặc đổi cột.
export const SEQ_EPOCH_MS = Date.UTC(2026, 0, 1)
export const SEQ_TICK_MS = 100
