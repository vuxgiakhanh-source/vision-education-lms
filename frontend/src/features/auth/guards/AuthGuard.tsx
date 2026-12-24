'use client'

import { createContext, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import Link from 'next/link'
import { dashboardPath } from '../session/dashboardPath'
import { usePathname, useRouter } from 'next/navigation'
import { meService } from '../me/services/meService'
import { ActivityPulse } from '../../../components/ActivityPulse'
import { useLiveRevision } from '../../../lib/useLiveRevision'
import { getAccessToken, refreshAccessToken, subscribeAccessToken, tokenUserId, signOut } from '../session/accessToken'
import type { MeResponse, UserRole } from '../me/types/meTypes'

type AuthGuardProps = {
    children: ReactNode
    requiredRole?: UserRole
}

const AuthProfileContext = createContext<MeResponse | null>(null)

export function useAuthProfile() {
    return useContext(AuthProfileContext)
}

const getServerSnapshot = () => undefined
const RESTORE_RETRY_MS = 5_000

export function AuthGuard({ children, requiredRole }: AuthGuardProps) {
    const router = useRouter()
    const pathname = usePathname()
    const token = useSyncExternalStore(subscribeAccessToken, getAccessToken, getServerSnapshot)
    const [restoreFailed, setRestoreFailed] = useState(false)
    const [restoreOffline, setRestoreOffline] = useState(false)

    useEffect(() => {
        if (token !== null && token !== '') return
        // Chưa có access token (mở lại trình duyệt, token cũ đã xóa): thử phiên "Ghi nhớ đăng nhập" trước khi
        // đưa về màn đăng nhập. Thành công thì setAccessToken báo cho hook này và trang hiện ra bình thường.
        // Lỗi mạng hoặc máy chủ: phiên có thể vẫn còn, thử lại sau vài giây thay vì đưa về màn đăng nhập.
        let cancelled = false
        let retryTimer: ReturnType<typeof setTimeout> | undefined
        const restore = () => {
            refreshAccessToken().then((fresh) => {
                if (cancelled || fresh) return
                setRestoreFailed(true)
                router.replace('/login')
            }, () => {
                if (cancelled) return
                setRestoreOffline(true)
                retryTimer = setTimeout(restore, RESTORE_RETRY_MS)
            })
        }
        restore()
        return () => {
            cancelled = true
            clearTimeout(retryTimer)
        }
    }, [router, token])

    if (!token) {
        if (restoreFailed) return null
        return (
            <p role="status" className="p-6 text-center">
                {restoreOffline ? 'Mất kết nối tới máy chủ. Đang thử khôi phục phiên đăng nhập…' : 'Đang khôi phục phiên đăng nhập…'}
            </p>
        )
    }
    if (pathname === '/change-password') return children

    // Gắn theo tài khoản, không theo chuỗi token: token được làm mới (cùng người) không được dựng lại cả trang.
    return <PasswordChangeGuard key={tokenUserId(token) ?? token} requiredRole={requiredRole}>{children}</PasswordChangeGuard>
}

function PasswordChangeGuard({ children, requiredRole }: AuthGuardProps) {
    const router = useRouter()
    const pathname = usePathname()
    const [profileCheck, setProfileCheck] = useState<MeResponse | 'checking' | 'failed'>('checking')
    const studentId = typeof profileCheck === 'object' && profileCheck.role === 'student' ? profileCheck.id : null
    const accountRevision = useLiveRevision(studentId !== null, 'profile', 'account')

    useEffect(() => {
        if (!accountRevision || studentId === null) return
        const controller = new AbortController()
        void meService.getMe(controller.signal).then(profile => {
            if (controller.signal.aborted || profile.id !== studentId) return
            setProfileCheck(current => typeof current === 'object' && current.id === studentId
                ? { ...current, full_name: profile.full_name } : current)
        }).catch(() => {
            // authenticatedApi handles revoked sessions. A network failure alone must not sign out.
        })
        return () => controller.abort()
    }, [studentId, accountRevision])

    useEffect(() => {
        if (profileCheck !== 'checking') return
        const controller = new AbortController()

        async function loadProfile() {
            try {
                const profile = await meService.getMe(controller.signal)
                if (controller.signal.aborted) return

                if (profile.must_change_password) {
                    router.replace('/change-password')
                } else {
                    setProfileCheck(profile)
                }
            } catch {
                if (!controller.signal.aborted) setProfileCheck('failed')
            }
        }

        void loadProfile()
        return () => controller.abort()
    }, [profileCheck, router])

    if (profileCheck === 'failed') {
        return (
            <div className="mx-auto max-w-md p-6 text-center">
                <p role="alert">Không thể xác minh tài khoản. Vui lòng thử lại.</p>
                <button
                    type="button"
                    className="mt-3 rounded-md border px-4 py-2"
                    onClick={() => setProfileCheck('checking')}
                >
                    Thử lại
                </button>
            </div>
        )
    }

    if (profileCheck === 'checking') return <p role="status" className="p-6 text-center">Đang xác minh tài khoản…</p>

    const assistant = requiredRole === 'teacher' && profileCheck.role === 'teaching_assistant'
        && !pathname.startsWith('/teacher-finance')
        && !pathname.startsWith('/teacher-archive')
    if (requiredRole && profileCheck.role !== requiredRole && !assistant) {
        return (
            <main className="p-6">
                <h1 className="text-xl font-semibold">Không có quyền truy cập</h1>
                <p className="mt-2">Tài khoản của bạn chưa được cấp quyền vào khu vực này.</p>
                <div className="mt-3 flex flex-wrap gap-3">
                    <Link href={dashboardPath(profileCheck.role) ?? '/'} replace className="rounded-md border px-4 py-2">
                        Về trang chủ
                    </Link>
                    <button className="rounded-md border px-4 py-2" type="button" onClick={() => void signOut()}>Đăng xuất</button>
                </div>
            </main>
        )
    }

    return <AuthProfileContext.Provider value={profileCheck}><ActivityPulse>{children}</ActivityPulse></AuthProfileContext.Provider>
}
