'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { AuthGuard, useAuthProfile } from '../guards/AuthGuard'
import { dashboardPath } from './dashboardPath'
import { signOut } from './accessToken'

function DashboardRedirect() {
    const role = useAuthProfile()?.role
    const router = useRouter()

    useEffect(() => {
        const destination = dashboardPath(role)
        if (destination) router.replace(destination)
    }, [role, router])

    if (!dashboardPath(role)) return <div className="p-6 text-center">
        <p role="status">Chưa có trang chủ cho vai trò này.</p>
        <button className="mt-3 rounded-md border px-4 py-2" type="button" onClick={() => void signOut()}>Đăng xuất</button>
    </div>
    return <p role="status" className="p-6 text-center">Đang mở trang chủ…</p>
}

export function SessionHome() {
    return <AuthGuard><DashboardRedirect /></AuthGuard>
}
