// Toàn màn hình qua API chuẩn, có dự phòng tiền tố webkit (Safari cũ, iPad). iPhone Safari không cho phần tử
// thường vào toàn màn hình: các hàm ở đây trả false để màn hình gọi xử lý.
type WebkitDocument = Document & {
    webkitFullscreenEnabled?: boolean
    webkitFullscreenElement?: Element | null
    webkitExitFullscreen?: () => void
}
type WebkitElement = HTMLElement & { webkitRequestFullscreen?: () => void }

export const FULLSCREEN_CHANGE_EVENTS = ['fullscreenchange', 'webkitfullscreenchange'] as const

export function subscribeFullscreen(listener: () => void): () => void {
    for (const event of FULLSCREEN_CHANGE_EVENTS) document.addEventListener(event, listener)
    return () => {
        for (const event of FULLSCREEN_CHANGE_EVENTS) document.removeEventListener(event, listener)
    }
}

export function isFullscreenSupported(doc: Document = document): boolean {
    const d = doc as WebkitDocument
    return Boolean(d.fullscreenEnabled || d.webkitFullscreenEnabled)
}

export function isFullscreen(doc: Document = document): boolean {
    const d = doc as WebkitDocument
    return Boolean(d.fullscreenElement || d.webkitFullscreenElement)
}

// Phải gọi trong trình xử lý thao tác của người dùng (bấm nút), trình duyệt mới cho vào toàn màn hình.
export async function requestFullscreen(element: HTMLElement = document.documentElement): Promise<boolean> {
    if (!isFullscreenSupported(element.ownerDocument)) return false
    try {
        if (typeof element.requestFullscreen === 'function') {
            await element.requestFullscreen({ navigationUI: 'hide' })
            return true
        }
        const legacy = (element as WebkitElement).webkitRequestFullscreen
        if (typeof legacy === 'function') {
            legacy.call(element)
            return true
        }
    } catch {
        // Trình duyệt có thể từ chối theo chính sách fullscreen.
    }
    return false
}

export async function exitFullscreen(element: HTMLElement = document.documentElement): Promise<void> {
    const doc = element.ownerDocument as WebkitDocument
    try {
        if (doc.fullscreenElement === element) await doc.exitFullscreen()
        else if (doc.webkitFullscreenElement === element) doc.webkitExitFullscreen?.()
    } catch {
        // Trình duyệt có thể đã thoát toàn màn hình trước khi lệnh hoàn tất.
    }
}
