import { api } from '../../../lib/axios'

// Access token nằm trong localStorage như trước. Refresh token ("Ghi nhớ đăng nhập") nằm trong cookie httpOnly do
// backend đặt: JavaScript không đọc được, chỉ gửi kèm khi gọi /auth/refresh và /auth/logout (withCredentials).
const KEY = 'access_token'
const CHANGED = 'lms-access-token-changed'

export function getAccessToken(): string | null {
    return localStorage.getItem(KEY)
}

export function setAccessToken(token: string): void {
    localStorage.setItem(KEY, token)
    // Sự kiện 'storage' chỉ báo cho tab KHÁC; tab hiện tại cần sự kiện riêng để AuthGuard cập nhật.
    window.dispatchEvent(new Event(CHANGED))
}

export function clearAccessToken(): void {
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
        const id = Number(JSON.parse(atob(part.padEnd(part.length + ((4 - (part.length % 4)) % 4), '='))).id)
        return Number.isInteger(id) ? id : null
    } catch {
        return null
    }
}

let refreshing: Promise<string | null> | null = null

/**
 * Xin access token mới bằng phiên ghi nhớ. Nhiều request cùng gặp 401 chỉ gọi /auth/refresh một lần.
 * Trả null khi không có phiên (chưa tick "Ghi nhớ", hết 7 ngày, đã đăng xuất, tài khoản bị khóa).
 */
export function refreshAccessToken(): Promise<string | null> {
    refreshing ??= api
        .post<{ access_token: string }>('/auth/refresh', null, { withCredentials: true })
        .then((response) => {
            setAccessToken(response.data.access_token)
            return response.data.access_token
        })
        .catch(() => null)
        .finally(() => {
            refreshing = null
        })
    return refreshing
}

/** Đăng xuất: thu hồi phiên ghi nhớ trên máy chủ (nếu có) rồi xóa token trong máy. */
export async function signOut(): Promise<void> {
    try {
        await api.post('/auth/logout', null, { withCredentials: true })
    } catch {
        // Mất mạng thì vẫn đăng xuất trong máy; phiên trên máy chủ tự hết hạn.
    } finally {
        clearAccessToken()
    }
}
