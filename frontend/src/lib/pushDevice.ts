import { api } from './axios'

// Thông báo đẩy của trình duyệt này. Người dùng tự tắt thì nhớ lại để không tự bật khi đăng nhập lần sau.
const TURNED_OFF = 'lms-push-off'
// Bấm "Để sau" ở thẻ nhắc: chưa nhắc lại trên máy này trước mốc giờ đã lưu.
const REMIND_AT = 'lms-push-remind-at'
const REMIND_AFTER_MS = 3 * 24 * 60 * 60 * 1000
const PATH = '/notifications/push'

export type PushState = 'unsupported' | 'install' | 'blocked' | 'off' | 'on'

function supported() {
    return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
}

/** LMS đang mở từ biểu tượng trên Màn hình chính. */
function openedFromHomeScreen() {
    return window.matchMedia('(display-mode: standalone)').matches
}

/** iPhone và iPad chỉ cho bật thông báo sau khi thêm LMS vào Màn hình chính. */
function needsInstall() {
    const apple = /iPhone|iPad|iPod/.test(navigator.userAgent)
        || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
    return apple && !openedFromHomeScreen()
}

const headers = (token: string) => ({ Authorization: `Bearer ${token}` })

async function subscribe(registration: ServiceWorkerRegistration, publicKey: string) {
    const options = { userVisibleOnly: true, applicationServerKey: publicKey }
    try {
        return await registration.pushManager.subscribe(options)
    } catch (error) {
        // Máy chủ đã đổi khóa ký: bỏ đăng ký theo khóa cũ rồi đăng ký lại.
        const old = await registration.pushManager.getSubscription()
        if (!old) throw error
        await old.unsubscribe()
        return registration.pushManager.subscribe(options)
    }
}

async function register(token: string, publicKey: string) {
    await navigator.serviceWorker.register('/sw.js')
    const subscription = await subscribe(await navigator.serviceWorker.ready, publicKey)
    const { endpoint, keys } = subscription.toJSON()
    await api.put(PATH, { endpoint, keys }, { headers: headers(token) })
}

async function readPublicKey(token: string, signal?: AbortSignal) {
    const { data } = await api.get<{ public_key: string | null }>(PATH, { headers: headers(token), signal })
    return data.public_key
}

/** Gắn máy này với tài khoản đang đăng nhập nếu đã được cho phép từ trước. Không hiện hộp xin phép. */
export async function syncPush(token: string, signal: AbortSignal): Promise<{ state: PushState; publicKey?: string }> {
    if (!supported()) return { state: needsInstall() ? 'install' : 'unsupported' }
    const publicKey = await readPublicKey(token, signal)
    if (!publicKey) return { state: 'unsupported' }
    if (Notification.permission === 'denied') return { state: 'blocked', publicKey }
    if (Notification.permission !== 'granted' || localStorage.getItem(TURNED_OFF)) return { state: 'off', publicKey }
    signal.throwIfAborted()
    await register(token, publicKey)
    return { state: 'on', publicKey }
}

/** Gọi trực tiếp từ nút bấm: Safari chỉ hiện hộp xin phép ngay trong thao tác của người dùng. */
export async function enablePush(token: string, publicKey: string): Promise<PushState> {
    const permission = await Notification.requestPermission()
    if (permission !== 'granted') return permission === 'denied' ? 'blocked' : 'off'
    await register(token, publicKey)
    localStorage.removeItem(TURNED_OFF)
    return 'on'
}

/** Chỉ nhắc khi mở từ Màn hình chính. Người đã tự tắt thông báo thì không nhắc nữa. */
export function shouldRemindPush(): boolean {
    return openedFromHomeScreen() && !localStorage.getItem(TURNED_OFF)
        && Date.now() >= Number(localStorage.getItem(REMIND_AT))
}

export function remindPushLater(): void {
    localStorage.setItem(REMIND_AT, String(Date.now() + REMIND_AFTER_MS))
}

export async function disablePush(token: string): Promise<PushState> {
    localStorage.setItem(TURNED_OFF, '1')
    await forgetPushDevice(token)
    return 'off'
}

/** Gỡ máy này khỏi tài khoản, để người đăng nhập sau không nhận thông báo của người trước. */
export async function forgetPushDevice(token: string | null): Promise<void> {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return
    try {
        void navigator.clearAppBadge?.().catch(() => undefined)
        const registration = await navigator.serviceWorker.getRegistration('/')
        if (!registration) return
        await closeShownNotices(registration, () => true)
        const subscription = await registration.pushManager?.getSubscription()
        if (!subscription) return
        // Mất mạng thì hủy ngay trên máy vẫn đủ: dịch vụ đẩy báo địa chỉ đã hủy và máy chủ tự xóa.
        await Promise.allSettled([
            subscription.unsubscribe(),
            token && api.delete(PATH, {
                data: { endpoint: subscription.endpoint }, headers: headers(token), signal: AbortSignal.timeout(5_000),
            }),
        ])
    } catch {
        // Không để lỗi thông báo cản việc đăng xuất.
    }
}

async function closeShownNotices(registration: ServiceWorkerRegistration, read: (id: number) => boolean) {
    for (const shown of await registration.getNotifications()) {
        if (read(Number(shown.data?.id))) shown.close()
    }
}

/** Khớp số trên biểu tượng và thanh thông báo với chuông sau khi người dùng đọc trong LMS. */
export async function syncAppBadge(unread: number, readIds: number[]): Promise<void> {
    try {
        if (unread) await navigator.setAppBadge?.(unread)
        else await navigator.clearAppBadge?.()
        const registration = await navigator.serviceWorker?.getRegistration('/')
        if (registration) await closeShownNotices(registration, id => !unread || readIds.includes(id))
    } catch {
        // Trình duyệt không hỗ trợ số trên biểu tượng.
    }
}
