// Toàn màn hình qua API chuẩn, có dự phòng tiền tố webkit (Safari cũ, iPad). iPhone Safari không cho phần tử
// thường vào toàn màn hình: các hàm ở đây trả false thay vì ném lỗi, phòng thi vẫn chạy bình thường.
type WebkitDocument = Document & {
    webkitFullscreenEnabled?: boolean
    webkitFullscreenElement?: Element | null
}
type WebkitElement = HTMLElement & { webkitRequestFullscreen?: () => void }

export const FULLSCREEN_CHANGE_EVENTS = ['fullscreenchange', 'webkitfullscreenchange'] as const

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
        // Bị từ chối (không phải thao tác người dùng, chính sách trình duyệt): không bắt buộc nên bỏ qua.
    }
    return false
}
