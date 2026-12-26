import type { Viewport } from 'next'
import type { ReactNode } from 'react'
import { StudentDashboardLayout } from '../../components/layout/student/StudentDashboardLayout'
import { AuthGuard } from '../../features/auth/guards/AuthGuard'

// Thanh trạng thái điện thoại cùng màu đầu trang.
export const viewport: Viewport = { themeColor: [{ media: '(width < 40rem)', color: '#12294b' }] }

export default function StudentLayout({ children }: { children: ReactNode }) {
  return (
    <AuthGuard requiredRole="student">
      <StudentDashboardLayout>{children}</StudentDashboardLayout>
    </AuthGuard>
  )
}
