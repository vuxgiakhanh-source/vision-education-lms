import { isAxiosError } from 'axios'
import { api } from '../../../lib/axios'
import { forgetPushDevice } from '../../../lib/pushDevice'

// Access token nằm trong localStorage như trước. Refresh token ("Ghi nhớ đăng nhập") nằm trong cookie httpOnly do
// backend đặt: JavaScript không đọc được, gửi kèm khi làm mới phiên, đăng xuất và đổi mật khẩu.
const KEY = 'access_token'
const LOGGED_OUT = 'lms-explicit-logout'
const CHANGED = 'lms-access-token-changed'

export function getAccessToken(): string | null {
    return localStorage.getItem(KEY)
}

export function setAccessToken(token: string, allowRefresh = true): void {
    if (allowRefresh) localStorage.removeItem(LOGGED_OUT)
    else localStorage.setItem(LOGGED_OUT, '1')
    localStorage.setItem(KEY, token)
    // Sự kiện 'storage' chỉ báo cho tab KHÁC; tab hiện tại cần sự kiện riêng để AuthGuard cập nhật.
    window.dispatchEvent(new Event(CHANGED))
}

export function clearAccessToken(suspendRefresh = false): void {
    if (suspendRefresh) localStorage.setItem(LOGGED_OUT, '1')
    localStorage.removeItem(KEY)
    window.dispatchEvent(new Event(CHANGED))
}

export function subscribeAccessToken(onChange: () => void): () => void {
    window.addEventListener('storage', onChange)
    window.addEventListener(CHANGED, onChange)
    return () => {
        window.removeEventListener('storage', onChange)
        window.removeEventListener(CHANGED, onChange)
    }
}

/** Mã tài khoản trong token (không kiểm chữ ký, chỉ để biết token mới có còn là cùng người dùng hay không). */
export function tokenUserId(token: string | null): number | null {
    if (!token) return null
    try {
        const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
        const claim = JSON.parse(atob(part.padEnd(part.length + ((4 - (part.length % 4)) % 4), '='))).id
        const id = typeof claim === 'number' || typeof claim === 'string' ? Number(claim) : NaN
        return Number.isSafeInteger(id) && id > 0 ? id : null
    } catch {
        return null
    }
}

/** Không liên lạc được /auth/refresh (mất mạng, quá giờ, máy chủ lỗi 5xx): phiên có thể vẫn còn, không được đăng xuất. */
export class RefreshUnavailableError extends Error {
    constructor() {
        super('Chưa làm mới được phiên đăng nhập. Kiểm tra kết nối rồi thử lại.')
        this.name = 'RefreshUnavailableError'
    }
}

// Chỉ phản hồi 4xx của máy chủ mới chứng tỏ phiên ghi nhớ không dùng được nữa. 408 và 429 là lỗi tạm thời.
function sessionRejected(error: unknown): boolean {
    if (!isAxiosError(error) || !error.response) return false
    const { status } = error.response
    return status >= 400 && status < 500 && status !== 408 && status !== 429
}

let refreshing: Promise<string | null> | null = null

/**
 * Xin access token mới bằng phiên ghi nhớ. Nhiều request cùng gặp 401 chỉ gọi /auth/refresh một lần.
 * Trả null khi không còn phiên hợp lệ hoặc tài khoản đã bị khóa.
 * Ném RefreshUnavailableError khi lỗi mạng hoặc máy chủ: người gọi giữ phiên và báo lỗi tạm thời.
 */
export async function refreshAccessToken(expectedToken = getAccessToken()): Promise<string | null> {
    if (localStorage.getItem(LOGGED_OUT)) return null
    const expectedUser = tokenUserId(expectedToken)
    const current = getAccessToken()
    if (current !== expectedToken) {
        return expectedUser !== null && tokenUserId(current) === expectedUser ? current : null
    }
    refreshing ??= api
        .post<{ access_token: string }>('/auth/refresh', null, { withCredentials: true })
        .then(response => response.data.access_token)
        .catch((error: unknown) => {
            if (sessionRejected(error)) return null
            throw new RefreshUnavailableError()
        })
        .finally(() => {
            refreshing = null
        })
    const fresh = await refreshing
    if (!fresh || localStorage.getItem(LOGGED_OUT)) return null
    const freshUser = tokenUserId(fresh)
    if (freshUser === null || (expectedToken !== null && freshUser !== expectedUser)) return null
    const latest = getAccessToken()
    if (latest !== expectedToken) return tokenUserId(latest) === freshUser ? latest : null
    setAccessToken(fresh)
    return fresh
}

/** Dừng phiên cục bộ ngay, kể cả khi chưa liên lạc được với máy chủ. */
export async function signOut(): Promise<void> {
    const token = getAccessToken()
    clearAccessToken(true)
    await Promise.allSettled([
        // Lỗi thì vẫn giữ dấu đăng xuất để cookie cũ không tự khôi phục phiên.
        api.post('/auth/logout', null, {
            withCredentials: true,
            signal: AbortSignal.timeout(5_000),
        }),
        forgetPushDevice(token),
    ])
}
