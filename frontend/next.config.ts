import type { NextConfig } from 'next'

// API khác origin với trang (chạy trên máy) phải được phép gọi. Trên VPS là /api, đã nằm trong 'self'.
const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? ''
const apiOrigin = /^https?:/.test(apiUrl) ? ' ' + new URL(apiUrl).origin : ''

// Script, kết nối và khung chỉ được lấy từ chính LMS. Next chèn script khởi động ngay trong HTML nên còn cần
// 'unsafe-inline': chính sách này chặn mã tải từ trang lạ, chưa chặn được mã chèn thẳng vào trang.
// blob: cho tệp đề và ảnh tạo tạm, data: cho ảnh và phông trong bản xem Word.
const contentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob:${apiOrigin}`,
  "font-src 'self' data:",
  `connect-src 'self' blob: data:${apiOrigin}`,
  "worker-src 'self' blob:",
  `frame-src 'self' blob:${apiOrigin}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join('; ')

const nextConfig: NextConfig = {
  devIndicators: false,
  // 90 dành cho ảnh nền đăng nhập, mức 75 mặc định làm nhòe ô kẻ trên giấy.
  images: { qualities: [75, 90] },
  turbopack: { root: __dirname },
  // Trang chỉ chứa khung, dữ liệu do trình duyệt tự gọi API mỗi lần mở. Giữ khung 5 phút để bấm lại tab trên
  // sidebar đổi màn ngay, không chờ máy chủ Next (chế độ dev không tải trước trang).
  experimental: { staleTimes: { dynamic: 300 } },
  // Chặn thật. Nếu một màn hình hỏng vì chính sách này, đổi tạm tên header thành Content-Security-Policy-Report-Only
  // để trình duyệt chỉ ghi vi phạm vào console. Chế độ dev cần eval và WebSocket nên bỏ qua.
  async headers() {
    if (process.env.NODE_ENV === 'development') return []
    return [{
      source: '/:path*',
      headers: [{ key: 'Content-Security-Policy', value: contentSecurityPolicy }],
    }]
  },
  async redirects() {
    return [
      {
        source: '/teacher-journal',
        destination: '/teacher-dashboard',
        permanent: false,
      },
      {
        source: '/schedule',
        destination: '/student-schedule',
        permanent: false,
      },
      {
        source: '/dashboard',
        destination: '/student-dashboard',
        permanent: false,
      },
      {
        source: '/teacher/dashboard',
        destination: '/teacher-dashboard',
        permanent: false,
      },
    ]
  },
}

export default nextConfig
