import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  devIndicators: false,
  // 90 dành cho ảnh nền đăng nhập, mức 75 mặc định làm nhòe ô kẻ trên giấy.
  images: { qualities: [75, 90] },
  turbopack: { root: __dirname },
  // Trang chỉ chứa khung, dữ liệu do trình duyệt tự gọi API mỗi lần mở. Giữ khung 5 phút để bấm lại tab trên
  // sidebar đổi màn ngay, không chờ máy chủ Next (chế độ dev không tải trước trang).
  experimental: { staleTimes: { dynamic: 300 } },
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
