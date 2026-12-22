import { Suspense, type ReactNode } from 'react'
import { AuthGuard } from '../../features/auth/guards/AuthGuard'
import { AdminDashboardLayout } from '../../components/layout/admin/AdminDashboardLayout'
import '../../features/admin/pages/admin.css'
import '../../features/admin/pages/operations.css'

export default function AdminLayout({ children }: { children: ReactNode }) {
    return (
        <Suspense>
            <AuthGuard requiredRole="admin">
                <AdminDashboardLayout>{children}</AdminDashboardLayout>
            </AuthGuard>
        </Suspense>
    )
}
