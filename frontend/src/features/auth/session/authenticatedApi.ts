import { isAxiosError } from 'axios'
import { api, retryOnServiceUnavailable } from '../../../lib/axios'
import { clearAccessToken, getAccessToken, refreshAccessToken, tokenUserId } from './accessToken'

export const authenticatedApi = api.create()

// Lần gửi lại đi qua authenticatedApi.request nên vẫn chạy interceptor gắn token mới nhất.
retryOnServiceUnavailable(authenticatedApi)

authenticatedApi.interceptors.request.use(config => {
    if (typeof window === 'undefined') return config

    const token = getAccessToken()
    if (token) config.headers.set('Authorization', `Bearer ${token}`)
    return config
})

// Request đã gửi lại sau khi làm mới token: lần 401 thứ hai thì thôi, không lặp vô hạn.
const retried = new WeakSet<object>()

authenticatedApi.interceptors.response.use(undefined, async (error: unknown) => {
    if (typeof window === 'undefined' || !isAxiosError<{ detail?: { code?: string } }>(error)) {
        return Promise.reject(error)
    }

    const { response, config } = error
    const accountLocked = response?.status === 403 && response.data?.detail?.code === 'ACCOUNT_LOCKED'
    if (response?.status !== 401 && !accountLocked) return Promise.reject(error)

    const sentAuthorization = config?.headers.get('Authorization')
    const sentToken = typeof sentAuthorization === 'string' ? sentAuthorization.replace(/^Bearer /, '') : null
    if (response?.status === 401 && config && !retried.has(config)) {
        // Access token hết hạn: xin token mới bằng phiên "Ghi nhớ đăng nhập" (nếu có) rồi gửi lại đúng request đó.
        // Chỉ gửi lại khi token mới vẫn là cùng tài khoản, để không ghi dữ liệu dưới tên người khác.
        const fresh = await refreshAccessToken()
        if (fresh && tokenUserId(fresh) === tokenUserId(sentToken)) {
            retried.add(config)
            return authenticatedApi.request(config)
        }
    }

    const currentToken = getAccessToken()
    if (currentToken && sentToken === currentToken) {
        clearAccessToken()
        if (window.location.pathname !== '/login') window.location.href = '/login'
    }

    return Promise.reject(error)
})
