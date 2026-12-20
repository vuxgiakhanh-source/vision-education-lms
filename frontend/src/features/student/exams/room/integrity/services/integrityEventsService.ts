import { isAxiosError } from 'axios'
import { api } from '../../../../../../lib/axios'
import { env } from '../../../../../../lib/config'
import type { IntegrityCounters, IntegrityEvent } from '../integrityTracker'

export type IntegritySnapshot = IntegrityCounters & { epoch: number }

const EVENTS_PATH = '/student/exams/attempts/events'

export type SendOutcome = 'sent' | 'retry' | 'drop'

// Token lượt thi nằm trong thân yêu cầu (không qua header) vì sendBeacon không đặt được header Authorization.
// Dùng `api` thường, không dùng authenticatedApi: yêu cầu này không cần token đăng nhập.
export const integrityEventsService = {
    async send(attemptToken: string, events: IntegrityEvent[], integrity?: IntegritySnapshot): Promise<SendOutcome> {
        try {
            await api.post<{ recorded: number }>(EVENTS_PATH, { attempt_token: attemptToken, events, integrity })
            return 'sent'
        } catch (error) {
            const status = isAxiosError(error) ? error.response?.status : undefined
            // Không có phản hồi (mất mạng, hết thời gian chờ), máy chủ lỗi, hoặc bị giới hạn tần suất: gửi lại
            // nguyên lô. Máy chủ bỏ sự kiện trùng theo seq nên gửi lại không ghi đôi.
            if (status === undefined || status >= 500 || status === 408 || status === 429) return 'retry'
            // 4xx khác (token hết hạn khi lượt đã kết thúc, dữ liệu không hợp lệ): gửi lại cũng vô ích.
            return 'drop'
        }
    },

    // Gửi lúc trang sắp đóng. fetch keepalive trước (đặt được Content-Type JSON mà máy chủ cần),
    // không có thì sendBeacon. Không chờ kết quả; lô chưa chắc đã tới vẫn nằm trong sessionStorage để gửi lại.
    sendOnUnload(attemptToken: string, events: IntegrityEvent[], integrity?: IntegritySnapshot): boolean {
        const url = `${env.API_URL}${EVENTS_PATH}`
        const body = JSON.stringify({ attempt_token: attemptToken, events, integrity })
        try {
            if (typeof fetch === 'function') {
                void fetch(url, {
                    method: 'POST', body, keepalive: true, headers: { 'Content-Type': 'application/json' },
                }).catch(() => undefined)
                return true
            }
        } catch {
            // Trình duyệt cũ không hỗ trợ keepalive: thử sendBeacon.
        }
        if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
            return navigator.sendBeacon(url, new Blob([body], { type: 'application/json' }))
        }
        return false
    },
}
