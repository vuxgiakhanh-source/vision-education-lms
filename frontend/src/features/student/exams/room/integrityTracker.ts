// Phần thuần của bộ theo dõi: nhận tín hiệu kèm thời điểm, trả trạng thái mới. Không chạm DOM, không gọi mạng,
// nên kiểm được bằng Node mà không cần trình duyệt. Phần gắn sự kiện trình duyệt nằm ở integrityController.ts.
import {
    AWAY_MIN_MS,
    CLIPBOARD_COALESCE_MS,
    COUNT_BLUR_AS_AWAY,
    MAX_EVENTS_PER_REQUEST,
    MAX_QUEUED_EVENTS,
    SEQ_EPOCH_MS,
    SEQ_TICK_MS,
    UNLOAD_GRACE_MS,
} from './integrityConfig'

// Cùng tên trường với `progress` khi lưu bài (ProgressIn ở backend). Máy chủ chỉ giữ giá trị lớn nhất,
// nên mọi bộ đếm ở đây chỉ được tăng.
export type IntegrityCounters = {
    away_count: number
    away_ms: number
    fullscreen_exit_count: number
    offline_count: number
}

// Khớp ALLOWED_EVENT_TYPES ở backend/app/modules/exams/domain/monitor.py.
export type IntegrityEventType =
    | 'visibility_hidden' | 'visibility_visible' | 'blur' | 'focus' | 'fullscreen_exit' | 'fullscreen_enter'
    | 'offline' | 'online' | 'pagehide' | 'copy' | 'paste' | 'contextmenu'

export type IntegrityEvent = {
    type: IntegrityEventType
    // Tăng dần trong suốt lượt thi; máy chủ bỏ sự kiện có seq không lớn hơn seq lớn nhất đã ghi.
    seq: number
    // Số mili giây kể từ lúc bắt đầu theo dõi lượt thi này (giữ nguyên qua các lần tải lại trang).
    offset_ms: number
    payload?: { away_ms: number }
}

export type IntegritySignal =
    | { kind: 'visibility'; hidden: boolean }
    | { kind: 'focus'; focused: boolean }
    | { kind: 'fullscreen'; active: boolean }
    | { kind: 'network'; online: boolean }
    | { kind: 'pagehide' }
    | { kind: 'clipboard'; type: 'copy' | 'paste' | 'contextmenu' }

export type IntegrityState = {
    counters: IntegrityCounters
    hidden: boolean
    focused: boolean
    fullscreen: boolean
    online: boolean
    // Thời điểm bắt đầu lần rời màn hình đang diễn ra; null khi em đang ở trên trang thi.
    awaySince: number | null
    originMs: number
    lastSeq: number
    queue: IntegrityEvent[]
}

// Phần được lưu vào sessionStorage để tải lại trang không đếm lại từ 0 và không đếm trùng.
export type SavedIntegrity = Pick<IntegrityState, 'counters' | 'awaySince' | 'originMs' | 'lastSeq' | 'queue'>

export type Environment = { hidden: boolean; focused: boolean; fullscreen: boolean; online: boolean }

const ZERO: IntegrityCounters = { away_count: 0, away_ms: 0, fullscreen_exit_count: 0, offline_count: 0 }

function isAway(s: Pick<IntegrityState, 'hidden' | 'focused'>): boolean {
    return s.hidden || (COUNT_BLUR_AS_AWAY && !s.focused)
}

function nonNegativeInt(value: unknown): number {
    return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0
}

// Số thứ tự không chỉ +1: lấy tối thiểu theo đồng hồ (1/10 giây kể từ SEQ_EPOCH_MS). Nhờ vậy khi mất
// sessionStorage (mở tab mới, đổi máy) seq mới vẫn lớn hơn seq đã gửi trước đó và không bị máy chủ coi là trùng,
// miễn là trước đó không gửi dồn quá 10 sự kiện mỗi giây trong thời gian dài.
export function nextSeq(lastSeq: number, now: number): number {
    return Math.max(lastSeq + 1, Math.floor((now - SEQ_EPOCH_MS) / SEQ_TICK_MS))
}

function pushEvent(
    state: IntegrityState, type: IntegrityEventType, now: number, payload?: IntegrityEvent['payload'],
): IntegrityState {
    const seq = nextSeq(state.lastSeq, now)
    const event: IntegrityEvent = { type, seq, offset_ms: Math.max(0, Math.round(now - state.originMs)) }
    if (payload) event.payload = payload
    const queue = [...state.queue, event]
    return { ...state, lastSeq: seq, queue: queue.length > MAX_QUEUED_EVENTS ? queue.slice(-MAX_QUEUED_EVENTS) : queue }
}

// Đóng lần rời màn hình đang mở (nếu có) và cộng vào bộ đếm. Trả kèm thời lượng để ghi vào sự kiện.
function closeAway(state: IntegrityState, now: number): { state: IntegrityState; awayMs: number | null } {
    if (state.awaySince === null) return { state, awayMs: null }
    const duration = Math.max(0, now - state.awaySince)
    const next = { ...state, awaySince: null }
    if (duration < AWAY_MIN_MS) return { state: next, awayMs: null }
    return {
        state: {
            ...next,
            counters: {
                ...state.counters,
                away_count: state.counters.away_count + 1,
                away_ms: state.counters.away_ms + Math.round(duration),
            },
        },
        awayMs: Math.round(duration),
    }
}

export function createIntegrityState(
    env: Environment,
    now: number,
    saved?: SavedIntegrity | null,
    serverCounters?: Partial<IntegrityCounters> | null,
): IntegrityState {
    let state: IntegrityState = {
        counters: { ...ZERO },
        ...env,
        awaySince: null,
        originMs: now,
        lastSeq: 0,
        queue: [],
    }
    if (saved) {
        state = {
            ...state,
            counters: {
                away_count: nonNegativeInt(saved.counters?.away_count),
                away_ms: nonNegativeInt(saved.counters?.away_ms),
                fullscreen_exit_count: nonNegativeInt(saved.counters?.fullscreen_exit_count),
                offline_count: nonNegativeInt(saved.counters?.offline_count),
            },
            originMs: typeof saved.originMs === 'number' && saved.originMs <= now ? saved.originMs : now,
            lastSeq: nonNegativeInt(saved.lastSeq),
            queue: Array.isArray(saved.queue) ? saved.queue.slice(-MAX_QUEUED_EVENTS) : [],
            // Trang bị đóng hoặc tải lại khi em đang ở ngoài: khoảng từ lúc rời tới lúc mở lại vẫn là thời gian
            // rời màn hình. Đóng nó MỘT lần ngay bây giờ; lần lưu kế tiếp không còn awaySince nên không đếm trùng.
            awaySince: typeof saved.awaySince === 'number' && saved.awaySince <= now ? saved.awaySince : null,
        }
        state = closeAway(state, now).state
    }
    if (serverCounters) {
        // Máy chủ chỉ giữ số lớn nhất từng nhận. Đổi máy hay mở tab mới (mất sessionStorage) mà đếm lại từ 0 thì
        // các lần rời ở máy mới bị "nuốt" cho tới khi vượt số cũ. Bắt đầu từ số của máy chủ để cộng dồn đúng.
        const c = state.counters
        state = {
            ...state,
            counters: {
                away_count: Math.max(c.away_count, nonNegativeInt(serverCounters.away_count)),
                away_ms: Math.max(c.away_ms, nonNegativeInt(serverCounters.away_ms)),
                fullscreen_exit_count: Math.max(c.fullscreen_exit_count, nonNegativeInt(serverCounters.fullscreen_exit_count)),
                offline_count: Math.max(c.offline_count, nonNegativeInt(serverCounters.offline_count)),
            },
        }
    }
    // Mở trang khi đang ở ngoài (hiếm) thì bắt đầu tính từ lúc này.
    if (isAway(state)) state = { ...state, awaySince: now }
    return state
}

export function reduceIntegrity(state: IntegrityState, signal: IntegritySignal, now: number): IntegrityState {
    switch (signal.kind) {
        case 'visibility':
        case 'focus': {
            const flags = signal.kind === 'visibility'
                ? { hidden: signal.hidden, focused: state.focused }
                : { hidden: state.hidden, focused: signal.focused }
            if (flags.hidden === state.hidden && flags.focused === state.focused) return state
            const wasAway = isAway(state)
            let next: IntegrityState = { ...state, ...flags }
            let awayMs: number | null = null
            if (!wasAway && isAway(next)) next = { ...next, awaySince: now }
            else if (wasAway && !isAway(next)) ({ state: next, awayMs } = closeAway(next, now))
            const type: IntegrityEventType = signal.kind === 'visibility'
                ? (signal.hidden ? 'visibility_hidden' : 'visibility_visible')
                : (signal.focused ? 'focus' : 'blur')
            return pushEvent(next, type, now, awayMs === null ? undefined : { away_ms: awayMs })
        }
        case 'fullscreen': {
            if (signal.active === state.fullscreen) return state
            const next = { ...state, fullscreen: signal.active }
            if (signal.active) return pushEvent(next, 'fullscreen_enter', now)
            return pushEvent(
                { ...next, counters: { ...next.counters, fullscreen_exit_count: next.counters.fullscreen_exit_count + 1 } },
                'fullscreen_exit', now,
            )
        }
        case 'network': {
            if (signal.online === state.online) return state
            const next = { ...state, online: signal.online }
            if (signal.online) return pushEvent(next, 'online', now)
            return pushEvent(
                { ...next, counters: { ...next.counters, offline_count: next.counters.offline_count + 1 } },
                'offline', now,
            )
        }
        case 'pagehide': {
            // Khi tải lại hoặc đóng trang, trình duyệt báo "ẩn" ngay trước pagehide. Lần "rời" vừa mở trong khoảnh
            // khắc đó là do chính việc tải lại, không tính. Lần rời đã kéo dài từ trước thì chốt tới lúc này.
            // Thời gian trang đóng không tính là rời màn hình: cô thấy em mất kết nối và sự kiện pagehide trong nhật ký.
            let next = state
            if (state.awaySince !== null) {
                next = now - state.awaySince < UNLOAD_GRACE_MS
                    ? { ...state, awaySince: null }
                    : closeAway(state, now).state
            }
            return pushEvent(next, 'pagehide', now)
        }
        case 'clipboard': {
            const last = state.queue.at(-1)
            if (last?.type === signal.type && now - state.originMs - last.offset_ms < CLIPBOARD_COALESCE_MS) return state
            return pushEvent(state, signal.type, now)
        }
    }
}

// Bộ đếm để gộp vào `progress` khi lưu bài. Tính cả lần rời đang diễn ra, để em bỏ đi luôn (không quay lại)
// cô vẫn thấy. Vì thời lượng chỉ tăng nên giá trị gửi sau luôn không nhỏ hơn giá trị gửi trước.
export function progressCounters(state: IntegrityState, now: number): IntegrityCounters {
    return closeAway(state, now).state.counters
}

export function takeBatch(state: IntegrityState): IntegrityEvent[] {
    return state.queue.slice(0, MAX_EVENTS_PER_REQUEST)
}

// Bỏ khỏi hàng đợi các sự kiện máy chủ đã nhận (seq <= upToSeq). Sự kiện mới phát sinh trong lúc gửi vẫn giữ.
export function acknowledge(state: IntegrityState, upToSeq: number): IntegrityState {
    const queue = state.queue.filter(event => event.seq > upToSeq)
    return queue.length === state.queue.length ? state : { ...state, queue }
}

export function toSaved(state: IntegrityState): SavedIntegrity {
    const { counters, awaySince, originMs, lastSeq, queue } = state
    return { counters, awaySince, originMs, lastSeq, queue }
}
