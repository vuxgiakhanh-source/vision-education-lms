// Gắn bộ theo dõi thuần (integrityTracker.ts) vào sự kiện trình duyệt, lưu tạm vào sessionStorage và gửi nhật ký
// sự kiện lên máy chủ. Không phụ thuộc React; hook useExamIntegrity chỉ tạo và đăng ký lắng nghe lớp này.
import { FLUSH_INTERVAL_MS, MAX_EVENTS_PER_REQUEST, RETRY_BASE_MS, RETRY_MAX_MS } from './integrityConfig'
import { integrityEventsService, type SendOutcome } from './services/integrityEventsService'
import { FULLSCREEN_CHANGE_EVENTS, isFullscreen, isFullscreenSupported } from './fullscreen'
import {
    acknowledge,
    createIntegrityState,
    progressCounters,
    reduceIntegrity,
    takeBatch,
    toSaved,
    type IntegrityCounters,
    type IntegrityEvent,
    type IntegritySignal,
    type IntegrityState,
    type SavedIntegrity,
} from './integrityTracker'

export type IntegrityView = {
    awayCount: number
    awayMs: number
    fullscreenExitCount: number
    offlineCount: number
    isAway: boolean
    isFullscreen: boolean
    fullscreenSupported: boolean
    online: boolean
}

export const EMPTY_INTEGRITY_VIEW: IntegrityView = {
    awayCount: 0, awayMs: 0, fullscreenExitCount: 0, offlineCount: 0,
    isAway: false, isFullscreen: false, fullscreenSupported: false, online: true,
}

export type IntegritySender = {
    send(attemptToken: string, events: IntegrityEvent[]): Promise<SendOutcome>
    sendOnUnload(attemptToken: string, events: IntegrityEvent[]): boolean
}

export type IntegrityControllerOptions = {
    attemptId: number
    // Bộ đếm máy chủ trả về khi vào phòng (AttemptState.integrity), để máy mới đếm tiếp thay vì từ 0.
    serverCounters?: Partial<IntegrityCounters> | null
    // Đọc lúc gửi: token lượt thi có thể được thay khi lưu bài (giáo viên gia hạn). Đổi sau bằng setAttemptTokenGetter.
    getAttemptToken?: () => string | null | undefined
    sender?: IntegritySender
    now?: () => number
}

// fetch keepalive giới hạn tổng thân yêu cầu khoảng 64KB, nên lúc đóng trang chỉ gửi vài lô đầu.
const MAX_UNLOAD_BATCHES = 4

function storageKey(attemptId: number) {
    return `exam-integrity:${attemptId}`
}

function readSaved(attemptId: number): SavedIntegrity | null {
    try {
        const raw = window.sessionStorage.getItem(storageKey(attemptId))
        return raw ? (JSON.parse(raw) as SavedIntegrity) : null
    } catch {
        return null
    }
}

export class IntegrityController {
    private state: IntegrityState | null = null
    private view: IntegrityView = EMPTY_INTEGRITY_VIEW
    private listeners = new Set<() => void>()
    private cleanups: Array<() => void> = []
    private sending = false
    private retryCount = 0
    private retryTimer: ReturnType<typeof setTimeout> | null = null
    private readonly sender: IntegritySender
    private readonly now: () => number
    private getAttemptToken: () => string | null | undefined

    constructor(private readonly options: IntegrityControllerOptions) {
        this.sender = options.sender ?? integrityEventsService
        this.now = options.now ?? Date.now
        this.getAttemptToken = options.getAttemptToken ?? (() => null)
    }

    setAttemptTokenGetter(getter: () => string | null | undefined): void {
        this.getAttemptToken = getter
    }

    // Gọi trước start(): bộ đếm máy chủ trả về khi vào phòng.
    setServerCounters(counters: Partial<IntegrityCounters> | null | undefined): void {
        this.serverCounters = counters ?? null
    }

    private serverCounters: Partial<IntegrityCounters> | null = null

    // Gọi lại được sau stop() (React StrictMode chạy effect hai lần): luôn dựng lại từ bản đã lưu.
    start(): void {
        if (this.state) return
        const doc = document
        this.state = createIntegrityState(
            {
                hidden: doc.visibilityState === 'hidden',
                focused: doc.hasFocus(),
                fullscreen: isFullscreen(doc),
                online: navigator.onLine,
            },
            this.now(),
            readSaved(this.options.attemptId),
            this.serverCounters ?? this.options.serverCounters,
        )
        this.afterChange()

        const on = (target: EventTarget, type: string, handler: (event: Event) => void) => {
            target.addEventListener(type, handler)
            this.cleanups.push(() => target.removeEventListener(type, handler))
        }
        on(doc, 'visibilitychange', () => this.dispatch({ kind: 'visibility', hidden: doc.visibilityState === 'hidden' }))
        // blur/focus của window (không phải của từng ô nhập): chỉ phát khi cả cửa sổ mất hoặc nhận tiêu điểm.
        on(window, 'blur', event => {
            if (event.target === window) this.dispatch({ kind: 'focus', focused: false })
        })
        on(window, 'focus', event => {
            if (event.target === window) this.dispatch({ kind: 'focus', focused: true })
        })
        for (const type of FULLSCREEN_CHANGE_EVENTS) {
            on(doc, type, () => this.dispatch({ kind: 'fullscreen', active: isFullscreen(doc) }))
        }
        on(window, 'offline', () => this.dispatch({ kind: 'network', online: false }))
        on(window, 'online', () => {
            this.dispatch({ kind: 'network', online: true })
            this.retryNow()
        })
        on(doc, 'copy', () => this.dispatch({ kind: 'clipboard', type: 'copy' }))
        on(doc, 'paste', () => this.dispatch({ kind: 'clipboard', type: 'paste' }))
        on(doc, 'contextmenu', () => this.dispatch({ kind: 'clipboard', type: 'contextmenu' }))
        on(window, 'pagehide', () => this.handlePageHide())

        const interval = setInterval(() => void this.flush(), FLUSH_INTERVAL_MS)
        this.cleanups.push(() => clearInterval(interval))
        void this.flush()
    }

    stop(): void {
        for (const cleanup of this.cleanups.splice(0)) cleanup()
        if (this.retryTimer) clearTimeout(this.retryTimer)
        this.retryTimer = null
        this.persist()
        this.state = null
    }

    subscribe = (listener: () => void): (() => void) => {
        this.listeners.add(listener)
        return () => this.listeners.delete(listener)
    }

    getSnapshot = (): IntegrityView => this.view

    // Gộp vào `progress` của mỗi lần lưu bài.
    getProgress(): IntegrityCounters {
        return this.state
            ? progressCounters(this.state, this.now())
            : { away_count: 0, away_ms: 0, fullscreen_exit_count: 0, offline_count: 0 }
    }

    // Một lô mỗi lần, lô sau chỉ gửi khi lô trước xong, để seq tới máy chủ theo đúng thứ tự.
    async flush(): Promise<void> {
        if (!this.state || this.sending || this.retryTimer) return
        const token = this.getAttemptToken()
        const batch = takeBatch(this.state)
        if (!token || batch.length === 0) return
        this.sending = true
        let outcome: SendOutcome
        try {
            outcome = await this.sender.send(token, batch)
        } catch {
            outcome = 'retry'
        } finally {
            this.sending = false
        }
        if (!this.state) return
        if (outcome === 'retry') {
            const delay = Math.min(RETRY_BASE_MS * 2 ** this.retryCount, RETRY_MAX_MS)
            this.retryCount += 1
            this.retryTimer = setTimeout(() => {
                this.retryTimer = null
                void this.flush()
            }, delay)
            return
        }
        this.retryCount = 0
        this.state = acknowledge(this.state, batch[batch.length - 1].seq)
        this.afterChange()
        if (this.state.queue.length > 0) void this.flush()
    }

    private retryNow() {
        if (this.retryTimer) clearTimeout(this.retryTimer)
        this.retryTimer = null
        this.retryCount = 0
        void this.flush()
    }

    private dispatch(signal: IntegritySignal) {
        if (!this.state) return
        const next = reduceIntegrity(this.state, signal, this.now())
        if (next === this.state) return
        this.state = next
        this.afterChange()
        if (next.queue.length >= MAX_EVENTS_PER_REQUEST) void this.flush()
    }

    private handlePageHide() {
        this.dispatch({ kind: 'pagehide' })
        const token = this.getAttemptToken()
        if (!this.state || !token) return
        // Gửi cả những sự kiện đang trên đường gửi: nếu lô đó tới sau, máy chủ bỏ phần trùng theo seq.
        // Không xóa khỏi hàng đợi vì không biết lô có tới không; lần mở lại sẽ gửi lại, vẫn không ghi đôi.
        const queue = this.state.queue
        for (let i = 0; i < Math.min(queue.length, MAX_EVENTS_PER_REQUEST * MAX_UNLOAD_BATCHES); i += MAX_EVENTS_PER_REQUEST) {
            this.sender.sendOnUnload(token, queue.slice(i, i + MAX_EVENTS_PER_REQUEST))
        }
    }

    private persist() {
        if (!this.state) return
        try {
            window.sessionStorage.setItem(storageKey(this.options.attemptId), JSON.stringify(toSaved(this.state)))
        } catch {
            // Hết chỗ hoặc chế độ riêng tư: chỉ mất khả năng giữ số liệu qua lần tải lại.
        }
    }

    private afterChange() {
        this.persist()
        const s = this.state
        if (!s) return
        const view: IntegrityView = {
            awayCount: s.counters.away_count,
            awayMs: s.counters.away_ms,
            fullscreenExitCount: s.counters.fullscreen_exit_count,
            offlineCount: s.counters.offline_count,
            isAway: s.awaySince !== null,
            isFullscreen: s.fullscreen,
            fullscreenSupported: isFullscreenSupported(),
            online: s.online,
        }
        const old = this.view
        const changed = (Object.keys(view) as Array<keyof IntegrityView>).some(key => view[key] !== old[key])
        if (!changed) return
        this.view = view
        for (const listener of this.listeners) listener()
    }
}
