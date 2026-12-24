import { Suspense, type ReactNode } from 'react'
import { AuthGuard } from '../../features/auth/guards/AuthGuard'
import { AdminDashboardLayout } from '../../components/layout/admin/AdminDashboardLayout'

export default function AdminLayout({ children }: { children: ReactNode }) {
    return (
        <Suspense>
            <AuthGuard requiredRole="admin">
                <AdminDashboardLayout>{children}</AdminDashboardLayout>
            </AuthGuard>
        </Suspense>
    )
}
