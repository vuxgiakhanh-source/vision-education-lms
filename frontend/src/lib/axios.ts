import axios, { isAxiosError, type AxiosInstance, type InternalAxiosRequestConfig } from 'axios'
import { env } from './config'

// Không có timeout thì mạng yếu làm request treo vô hạn. Phòng thi dựa vào quy tắc
// "mỗi lần chỉ một request lưu đang chạy", nên một request treo sẽ chặn mọi lần lưu sau đó.
export const REQUEST_TIMEOUT_MS = 15_000

// 503 nghĩa là máy chủ từ chối trước khi xử lý (đăng nhập quá đông, hết kết nối DB, bộ đọc đề bận),
// nên gửi lại an toàn. Chỉ gửi lại trong khoảng thời gian giới hạn tính từ lần gửi đầu, để giờ cao điểm
// không thành vòng lặp vô hạn; hết hạn thì trả lỗi 503 của máy chủ ("Hệ thống đang đông...") cho giao diện.
const RETRY_BUDGET_MS_ON_503 = 90_000
const MAX_RETRY_DELAY_MS = 10_000
const MAX_RETRY_JITTER_MS = 2_000
// Trình duyệt chỉ đọc được Retry-After khi API khai báo Access-Control-Expose-Headers; không đọc được thì
// tự chọn ngẫu nhiên 2–8 giây như máy chủ.
const FALLBACK_RETRY_SECONDS = [2, 8] as const

type RetryableConfig = InternalAxiosRequestConfig & { firstSentAt?: number }

function retryDelayMs(retryAfter: unknown): number {
    const [min, max] = FALLBACK_RETRY_SECONDS
    let seconds = min + Math.random() * (max - min)
    if (typeof retryAfter === 'string' && retryAfter.trim()) {
        const value = Number(retryAfter)
        if (Number.isFinite(value) && value >= 0) seconds = value
        else {
            const date = Date.parse(retryAfter)
            if (Number.isFinite(date)) seconds = Math.max(0, (date - Date.now()) / 1000)
        }
    }
    // Thêm độ lệch 0–2 giây để các máy cùng nhận một Retry-After không gửi lại cùng một lúc.
    return Math.min(seconds * 1000 + Math.random() * MAX_RETRY_JITTER_MS, MAX_RETRY_DELAY_MS)
}

function wait(ms: number, signal: AbortSignal | undefined) {
    return new Promise<void>((resolve, reject) => {
        if (signal?.aborted) return reject(signal.reason)
        const timer = setTimeout(() => {
            signal?.removeEventListener('abort', stop)
            resolve()
        }, ms)
        function stop() {
            clearTimeout(timer)
            reject(signal?.reason)
        }
        signal?.addEventListener('abort', stop, { once: true })
    })
}

// Interceptor không được chép khi gọi instance.create(), nên mỗi instance phải tự gắn.
export function retryOnServiceUnavailable(instance: AxiosInstance) {
    instance.interceptors.request.use((config: RetryableConfig) => {
        config.firstSentAt ??= Date.now()
        return config
    })
    instance.interceptors.response.use(undefined, async (error: unknown) => {
        if (typeof window !== 'undefined' && isAxiosError(error)) {
            const trace = error.response?.headers?.['x-request-id']
            if (typeof trace === 'string' && /^[a-f0-9]{32}$/.test(trace)) {
                console.warn('Vision HTTP', error.response?.status, trace)
            }
            if (error.code === 'ERR_NETWORK') window.dispatchEvent(new Event('vision-network'))
            if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') {
                window.dispatchEvent(new Event('vision-timeout'))
            }
        }
        if (!isAxiosError(error) || error.response?.status !== 503 || !error.config) throw error
        const config = error.config as RetryableConfig
        const signal = config.signal instanceof AbortSignal ? config.signal : undefined
        const delay = retryDelayMs(error.response.headers['retry-after'])
        const elapsed = Date.now() - (config.firstSentAt ?? Date.now())
        if (elapsed + delay > RETRY_BUDGET_MS_ON_503 || signal?.aborted) throw error
        try {
            await wait(delay, signal)
        } catch {
            throw error
        }
        return instance.request(config)
    })
}

export const api = axios.create({
    baseURL: env.API_URL,
    timeout: REQUEST_TIMEOUT_MS,
    headers: {
        'Content-Type': 'application/json',
    },
})

retryOnServiceUnavailable(api)

export default api
