import { dashboardHeader } from '../../features/student/dashboard/mock/studentClassroomMock'
import type { ReactNode } from 'react'
import { StudentDashboardLayout } from '../../components/layout/student/StudentDashboardLayout'
import { AuthGuard } from '../../features/auth/guards/AuthGuard'

export default function StudentLayout({ children }: { children: ReactNode }) {
  return (
    <AuthGuard requiredRole="student">
      <StudentDashboardLayout headerData={dashboardHeader}>{children}</StudentDashboardLayout>
    </AuthGuard>
  )
}
