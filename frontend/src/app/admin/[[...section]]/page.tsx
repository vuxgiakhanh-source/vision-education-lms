import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { AuthGuard } from '../../../features/auth/guards/AuthGuard'
import { AdminPage } from '../../../features/admin/pages/AdminPage'
import { sections, type Section } from '../../../features/admin/types/admin'

export default async function AdminRoute({ params }: { params: Promise<{ section?: string[] }> }) {
    const path = (await params).section ?? []
    const section = (path[0] ?? 'overview') as Section
    if (path.length > 1 || !sections.includes(section)) notFound()
    return (
        <Suspense>
            <AuthGuard>
                <AdminPage key={section} section={section} />
            </AuthGuard>
        </Suspense>
    )
}
