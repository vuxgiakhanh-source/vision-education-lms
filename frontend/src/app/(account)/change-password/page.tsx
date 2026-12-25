import type { Viewport } from 'next'
import { ChangePasswordPage } from '../../../features/auth/change_password/pages/ChangePasswordPage'
import { AuthGuard } from '../../../features/auth/guards/AuthGuard'

// Thanh trạng thái của điện thoại cùng màu với đầu trang.
export const viewport: Viewport = { themeColor: '#1b3d6d' }

export default function ChangePasswordRoute() {
  return <AuthGuard><ChangePasswordPage /></AuthGuard>
}
