import { useEffect, useState } from 'react'
import { loadDocxPreviewPdf, type DocxPreviewProblem } from '../../sourceFileService'
import { TeacherPdfPages, usePdfDocument } from '../TeacherPdfPages'

type PreviewView = { pdfUrl: string } | 'fallback' | { problem: string }

const problemMessages: Record<Exclude<DocxPreviewProblem, 'preview_unavailable'>, string> = {
    preview_busy: 'Máy chủ đang bận tạo bản xem đề khác. Hãy thử lại sau ít phút.',
    preview_timeout: 'Tạo bản xem tệp Word quá lâu. Hãy thử lại.',
}

// Khung trái phải hiện đúng tệp cô đã tải lên: ưu tiên bản PDF máy chủ chuyển từ Word (giữ công thức, hình và
// ngắt trang). Máy chủ chưa có bộ chuyển thì dựng bản xem nhanh ngay trong trình duyệt.
export function TeacherDocxSourcePreview({ file, url, sourceFileId }: { file: File; url: string; sourceFileId: number }) {
    const [attempt, setAttempt] = useState(0)
    const [loaded, setLoaded] = useState<{ request: string; view: PreviewView } | null>(null)
    const request = `${sourceFileId}:${attempt}`

    useEffect(() => {
        const controller = new AbortController()
        let pdfUrl: string | undefined
        const show = (view: PreviewView) => {
            if (!controller.signal.aborted) setLoaded({ request: `${sourceFileId}:${attempt}`, view })
        }
        void loadDocxPreviewPdf(sourceFileId, controller.signal).then(
            (result) => {
                if (controller.signal.aborted) return
                if (result === 'preview_unavailable') show('fallback')
                else if (typeof result === 'string') show({ problem: problemMessages[result] })
                else {
                    pdfUrl = URL.createObjectURL(result)
                    show({ pdfUrl })
                }
            },
            () => show({ problem: 'Chưa tải được bản xem tệp Word.' }),
        )
        return () => {
            controller.abort()
            if (pdfUrl) URL.revokeObjectURL(pdfUrl)
        }
    }, [sourceFileId, attempt])

    // Kết quả của lần tải trước (tệp khác hoặc trước khi bấm Thử lại) không còn dùng được.
    const view = loaded?.request === request ? loaded.view : null
    if (view === 'fallback') return <DocxFilePreview file={file} url={url} />
    if (view && 'pdfUrl' in view) return <DocxPdfPreview pdfUrl={view.pdfUrl} file={file} url={url} />
    return (
        <div className="exam-review-viewport">
            {view === null ? <p className="exam-review-source-message" role="status">Đang tạo bản xem tệp Word…</p> : (
                <div className="exam-review-source-message exam-docx-preview-retry">
                    <p role="alert">{view.problem}</p>
                    <button className="exam-button" type="button" onClick={() => setAttempt((previous) => previous + 1)}>Thử lại</button>
                </div>
            )}
        </div>
    )
}

function DocxPdfPreview({ pdfUrl, file, url }: { pdfUrl: string; file: File; url: string }) {
    const pdf = usePdfDocument(pdfUrl)
    // pdf.js không mở được bản chuyển thì vẫn còn bản xem nhanh dựng từ chính tệp Word.
    if (pdf.failed) return <DocxFilePreview file={file} url={url} />
    return (
        <div className="exam-review-viewport" role="region" tabIndex={0} aria-label="Nội dung đề gốc">
            <TeacherPdfPages document={pdf} jump={null} />
        </div>
    )
}

function DocxFilePreview({ file, url }: { file: File; url: string }) {
    const [preview, setPreview] = useState<{ html: string } | 'failed' | null>(null)
    useEffect(() => {
        let cancelled = false
        async function render() {
            try {
                const { renderAsync } = await import('docx-preview')
                if (cancelled) return
                const container = document.implementation.createHTMLDocument().body
                await renderAsync(file, container, undefined, { useBase64URL: true, renderAltChunks: false })
                container.querySelectorAll('a[href]').forEach((link) => link.removeAttribute('href'))
                addVietnameseFallback(container)
                joinCombiningMarks(container)
                if (!cancelled) {
                    setPreview({ html: `<!doctype html><html lang="vi"><head><meta charset="utf-8">
                        <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'">
                        <style>${vietnameseFallbackFace} body { margin: 0; }
                        /* Trang rộng hơn khung thì lệch sang phải để cuộn được, không mất mép trái. */
                        body > .docx-wrapper { align-items: safe center; }</style></head><body>${container.innerHTML}</body></html>` })
                }
            } catch {
                if (!cancelled) setPreview('failed')
            }
        }
        void render()
        return () => { cancelled = true }
    }, [file])

    return (
        <div className="exam-review-viewport exam-docx-file-preview">
            {preview === null ? <p className="exam-review-source-message" role="status">Đang mở tệp Word…</p>
                : preview === 'failed' ? <p className="exam-review-source-message" role="status">
                    Chưa hiển thị được tệp Word. <a href={url} download>Tải tệp gốc</a> để mở bằng Word.
                </p>
                    : <>
                        <p className="exam-review-source-message exam-review-note">
                            Bản xem nhanh có thể thiếu công thức và một số hình. Tải tệp gốc để đối chiếu.
                        </p>
                        <iframe title="Toàn bộ đề Word" sandbox="allow-same-origin" srcDoc={preview.html}
                            onLoad={(event) => enableDocxZoom(event.currentTarget)} />
                    </>}
        </div>
    )
}

// docx-preview chỉ lấy font ascii/eastAsia, bỏ font hAnsi mà Word dùng cho chữ Việt. Font đầu không có chữ Việt
// (Georgia, .VnTime...) thì trình duyệt vẽ từng ký tự bằng font khác nên dấu bị rời. Font "vi-fallback" chỉ phủ
// các ký tự tiếng Việt (unicode-range) và lấy từ font có sẵn trên máy: local() không tải gì nên CSP vẫn giữ.
const vietnameseFallbackFace = `@font-face { font-family: "vi-fallback"; src: local("Times New Roman"), local("TimesNewRomanPSMT"),
    local("Liberation Serif"), local("Noto Serif"), local("DejaVu Serif");
    unicode-range: U+0102-0103, U+0110-0111, U+0128-0129, U+0168-0169, U+01A0-01B0, U+0300-0323, U+1EA0-1EF9; }`
const vietnameseFonts = ['times new roman', 'arial', 'calibri', 'cambria', 'tahoma', 'verdana', 'segoe ui']
const cssKeywords = ['inherit', 'initial', 'unset', 'revert', 'revert-layer']

function addVietnameseFallback(container: HTMLElement) {
    const styles = Array.from(container.querySelectorAll('style'))
    const themeFonts = new Map<string, string>()
    // Font nhúng trong tệp chính là font Word dùng nên giữ nguyên.
    const embeddedFonts = new Set<string>()
    for (const style of styles) {
        const css = style.textContent ?? ''
        for (const [, name, family] of css.matchAll(/--docx-([\w-]+)-font:\s*([^;\r\n]+)/g)) themeFonts.set(name, family.trim())
        if (css.includes('@font-face')) {
            for (const [, families] of css.matchAll(/font-family:\s*([^;}\r\n]+)/g)) embeddedFonts.add(firstFontFamily(families))
        }
    }
    const withFallback = (families: string) => {
        // Font theo theme ("var(--docx-minorHAnsi-font)") được xét theo tên font thật của theme.
        const theme = families.trim().match(/^var\(--docx-([\w-]+)-font\)/)?.[1]
        const first = firstFontFamily((theme && themeFonts.get(theme)) || families)
        const keep = !first || first === 'vi-fallback' || cssKeywords.includes(first) || embeddedFonts.has(first)
            || vietnameseFonts.some((font) => first === font || first.startsWith(font + ' '))
        return keep ? families : `"vi-fallback", ${families}`
    }
    for (const style of styles) {
        const css = style.textContent ?? ''
        if (css.includes('@font-face')) continue
        style.textContent = css.replace(/font-family:\s*([^;}\r\n]+)/g, (_, families: string) => `font-family: ${withFallback(families.trim())}`)
    }
    container.querySelectorAll<HTMLElement>('[style*="font-family"]').forEach((element) => {
        element.style.fontFamily = withFallback(element.style.fontFamily)
    })
}

function firstFontFamily(families: string) {
    return (families.split(',')[0] ?? '').trim().replace(/^["']|["']$/g, '').toLowerCase()
}

// Đề gõ kiểu "Unicode tổ hợp" có khi tách dấu sang run sau ("hê" | "̣ "): mỗi run thành một span nên dấu đứng
// riêng, không ghép được với chữ trước. Đưa dấu về cuối đoạn chữ trước trong cùng đoạn văn rồi chuẩn hóa NFC.
function joinCombiningMarks(container: HTMLElement) {
    const walker = container.ownerDocument.createTreeWalker(container, NodeFilter.SHOW_TEXT)
    let previous: Text | null = null
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const text = node as Text
        if (text.parentElement?.closest('style')) continue
        const marks = text.data.match(/^[̀-ͯ]+/)?.[0]
        if (marks && previous && previous.parentElement?.closest('p') === text.parentElement?.closest('p')) {
            previous.data = (previous.data + marks).normalize('NFC')
            text.data = text.data.slice(marks.length)
        }
        text.data = text.data.normalize('NFC')
        if (text.data) previous = text
    }
}

function enableDocxZoom(frame: HTMLIFrameElement) {
    const doc = frame.contentDocument
    const surface = doc?.scrollingElement
    if (!doc || !surface) return
    // Trang Word rộng hơn khung thì thu cả trang cho vừa bề ngang (như PDF), đo khi chưa phóng to.
    // Trang rộng nhất cộng lề hai bên (lề phải không tính vào scrollWidth khi trang tràn).
    const pages = Array.from(doc.querySelectorAll<HTMLElement>('.docx-wrapper > section'))
    const pageWidth = Math.max(doc.body.scrollWidth, ...pages.map((page) => page.offsetWidth + 2 * page.offsetLeft))
    const fitScale = () => Math.min(1, surface.clientWidth / pageWidth)
    let scale = fitScale()
    let zoomed = false
    doc.body.style.zoom = String(scale)
    // Khung đổi cỡ (kéo cửa sổ) mà cô chưa tự phóng to thì vừa khung lại.
    frame.contentWindow?.addEventListener('resize', () => {
        if (zoomed) return
        scale = fitScale()
        doc.body.style.zoom = String(scale)
    })
    // Cho trang cha bắt cử chỉ trong khung. Sandbox vẫn chặn script của tài liệu.
    doc.addEventListener('wheel', (event) => {
        if (!event.ctrlKey || !event.cancelable) return
        event.preventDefault()
        const mode = event.deltaMode
        const delta = event.deltaY * (mode === WheelEvent.DOM_DELTA_LINE ? 16 : mode === WheelEvent.DOM_DELTA_PAGE ? frame.clientHeight : 1)
        const nextScale = Math.min(2.5, Math.max(Math.min(0.65, fitScale()), scale * Math.exp(-delta * 0.003)))
        zoomed = true
        if (nextScale === scale) return
        const ratio = nextScale / scale
        const left = (surface.scrollLeft + event.clientX) * ratio - event.clientX
        const top = (surface.scrollTop + event.clientY) * ratio - event.clientY
        doc.body.style.zoom = String(nextScale)
        surface.scrollTo(left, top)
        scale = nextScale
    }, { passive: false })
}
