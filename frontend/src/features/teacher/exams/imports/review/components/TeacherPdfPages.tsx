'use client'

import { Minus, Plus } from 'lucide-react'
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from 'pdfjs-dist'

// pdfUrl null: chưa có tệp để mở (ví dụ bản PDF máy chủ đang tạo), chưa tải gì.
export function usePdfDocument(pdfUrl: string | null) {
    const [loadedFile, setFile] = useState<{ url: string; pdf?: PDFDocumentProxy }>()

    useEffect(() => {
        let active = true
        let task: PDFDocumentLoadingTask | undefined
        if (!pdfUrl) return

        async function open() {
            if (!pdfUrl) return
            const { getDocument, GlobalWorkerOptions } = await import('pdfjs-dist')
            if (!active) return
            GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).href
            task = getDocument({ url: pdfUrl })
            const loaded = await task.promise
            if (active) setFile({ url: pdfUrl, pdf: loaded })
        }

        void open().catch(() => { if (active) setFile({ url: pdfUrl }) })
        return () => {
            active = false
            void task?.destroy().catch(() => {})
        }
    }, [pdfUrl])

    const current = loadedFile?.url === pdfUrl ? loadedFile : undefined
    return { pdf: current?.pdf, failed: !!current && !current.pdf }
}

const minZoom = 0.5
const maxZoom = 2.5

// onFirstPage: trang 1 đã vẽ xong (hoặc lỗi), để nơi gọi giữ bản xem tạm tới lúc đó thay vì để khung trắng.
export function TeacherPdfPages({ document, jump, onFirstPage }: {
    document: ReturnType<typeof usePdfDocument>
    jump: { page: number } | null
    onFirstPage?: () => void
}) {
    const { pdf, failed } = document
    const pages = useRef<HTMLDivElement>(null)
    // Chỉ phóng trang đề, không phóng cả màn hình. anchor: điểm trong khung giữ nguyên vị trí khi đổi cỡ.
    const [zoom, setZoom] = useState(1)
    const shownZoom = useRef(1)
    const anchor = useRef({ x: 0, y: 0 })
    const zoomTo = useEffectEvent((next: number, x: number, y: number) => {
        anchor.current = { x, y }
        setZoom(Math.min(maxZoom, Math.max(minZoom, next)))
    })

    useLayoutEffect(() => {
        const viewport = pages.current?.parentElement
        const ratio = zoom / shownZoom.current
        shownZoom.current = zoom
        if (!viewport || ratio === 1) return
        const { x, y } = anchor.current
        viewport.scrollTo((viewport.scrollLeft + x) * ratio - x, (viewport.scrollTop + y) * ratio - y)
    }, [zoom])

    useEffect(() => {
        const viewport = pages.current?.parentElement
        if (!pdf || !viewport) return
        // Chụm hai ngón trên bàn di cũng đến dưới dạng wheel kèm ctrlKey.
        const onWheel = (event: WheelEvent) => {
            if (!event.ctrlKey) return
            event.preventDefault()
            const box = viewport.getBoundingClientRect()
            const delta = event.deltaY * (event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1)
            zoomTo(shownZoom.current * Math.exp(-delta * 0.0015), event.clientX - box.left, event.clientY - box.top)
        }
        viewport.addEventListener('wheel', onWheel, { passive: false })
        return () => viewport.removeEventListener('wheel', onWheel)
    }, [pdf])

    useEffect(() => {
        if (!jump || !pdf || !pages.current) return
        const target = pages.current.children.item(jump.page - 1)
        const viewport = pages.current.parentElement
        if (target && viewport) {
            viewport.scrollTop += target.getBoundingClientRect().top - viewport.getBoundingClientRect().top
        }
    }, [jump, pdf])

    if (failed) return <p className="exam-review-source-message" role="status">Chưa hiển thị được PDF. Hãy thử mở đề gốc trong tab mới.</p>
    if (!pdf) return <p className="exam-review-source-message" role="status">Đang mở PDF…</p>

    const zoomStep = (step: number) => {
        anchor.current = { x: (pages.current?.parentElement?.clientWidth ?? 0) / 2, y: 0 }
        setZoom(current => Math.min(maxZoom, Math.max(minZoom, Math.round((current + step) * 4) / 4)))
    }
    const zoomButton = 'grid size-9 cursor-pointer place-items-center rounded-full text-[#17375e] hover:bg-[#e6effb] focus-visible:outline-2 focus-visible:outline-[#0a57d0] disabled:cursor-default disabled:opacity-40'
    return (
        <>
            <div className="exam-review-source mx-auto" ref={pages} style={{ width: `${zoom * 100}%` }}>
                {Array.from({ length: pdf.numPages }, (_, index) => (
                    <PdfPage key={index} pdf={pdf} number={index + 1} onShown={index === 0 ? onFirstPage : undefined} />
                ))}
            </div>
            <div className="pointer-events-none sticky bottom-13 left-0 z-10 flex h-0 w-full justify-center">
                <div role="group" aria-label="Cỡ trang đề" className="pointer-events-auto flex h-10 items-center rounded-full border border-[#c9d8ec] bg-white px-0.5 shadow-[0_2px_8px_#18375526]">
                    <button type="button" className={zoomButton} aria-label="Thu nhỏ đề" disabled={zoom <= minZoom} onClick={() => zoomStep(-.25)}><Minus size={16} aria-hidden="true" /></button>
                    <button type="button" className="min-w-12 cursor-pointer text-center text-[13px] font-semibold text-[#17375e] tabular-nums" title="Về vừa khung"
                        onClick={() => zoomStep(1 - zoom)}>{Math.round(zoom * 100)}%</button>
                    <button type="button" className={zoomButton} aria-label="Phóng to đề" disabled={zoom >= maxZoom} onClick={() => zoomStep(.25)}><Plus size={16} aria-hidden="true" /></button>
                </div>
            </div>
        </>
    )
}

// Vị trí câu kế tiếp trong tệp, để biết ảnh câu dừng ở đâu.
export type PdfQuestionPosition = { page: number; top: number }

export function TeacherPdfQuestionImage({ pdf, pageNumber, top, next, questionNumber }: {
    pdf?: PDFDocumentProxy
    pageNumber: number
    top: number
    next?: PdfQuestionPosition
    questionNumber: number
}) {
    const host = useRef<HTMLDivElement>(null)
    const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading')
    const nextPage = next?.page
    const nextTop = next?.top

    useEffect(() => {
        const element = host.current
        if (!pdf || !element) return
        let active = true
        let task: RenderTask | undefined
        // Câu tràn sang trang sau khi câu kế tiếp bắt đầu ở đúng trang sau. Cách xa hơn (thường là phần lời giải
        // xen giữa) thì chỉ lấy tới hết trang đầu như trước.
        const spansNextPage = nextPage === pageNumber + 1 && nextTop !== undefined
        const slices = [{
            page: pageNumber,
            start: Math.max(0, top - 8), // chừa lề nhỏ để giữ dấu và số câu
            end: nextPage === pageNumber && nextTop !== undefined && nextTop > top ? nextTop - 4 : undefined,
        }]
        if (spansNextPage) slices.push({ page: nextPage, start: 0, end: nextTop - 4 })
        const image = document.createElement('canvas')
        image.setAttribute('role', 'img')
        image.setAttribute('aria-label', `Ảnh gốc câu ${questionNumber}, trang ${pageNumber}${spansNextPage ? `–${nextPage}` : ''}`)

        async function render() {
            if (!pdf || !element) return
            const canvases: HTMLCanvasElement[] = []
            let padding = 0
            for (const slice of slices) {
                const page = await pdf.getPage(slice.page)
                if (!active) return
                const original = page.getViewport({ scale: 1 })
                const scale = 1300 / Math.max(original.width, original.height)
                const viewport = page.getViewport({ scale })
                // Bộ đọc trả vị trí tính từ mép trên trang.
                const end = Math.min(original.height, slice.end ?? original.height)
                if (end <= slice.start) continue
                const canvas = document.createElement('canvas')
                canvas.width = Math.ceil(viewport.width)
                canvas.height = Math.ceil((end - slice.start) * scale)
                task = page.render({ canvas, viewport, transform: [1, 0, 0, 1, 0, -slice.start * scale] })
                await task.promise
                canvases.push(canvas)
                padding = Math.ceil(scale * 5)
            }
            if (!active) return
            joinQuestionSlices(canvases, image, padding)
            element.append(image)
            setStatus('ready')
        }

        void render().catch(() => { if (active) setStatus('failed') })
        return () => {
            active = false
            task?.cancel()
            image.remove()
        }
    }, [pdf, pageNumber, top, nextPage, nextTop, questionNumber])

    return (
        <div className="exam-review-pdf-question-image" ref={host}>
            {status === 'loading' && <p className="exam-review-note">Đang lấy ảnh câu từ PDF…</p>}
            {status === 'failed' && <p className="exam-review-note">Chưa hiển thị được ảnh câu. Mở trang gốc để kiểm tra.</p>}
        </div>
    )
}

// Cắt bỏ khoảng trắng của từng mảnh rồi xếp chồng theo thứ tự trang. Các mảnh dùng chung lề trái phải để chữ
// ở hai trang thẳng hàng. Mảnh trắng hoàn toàn (câu kết thúc đúng cuối trang) bị bỏ qua.
function joinQuestionSlices(sources: HTMLCanvasElement[], image: HTMLCanvasElement, padding: number) {
    const pieces = sources.flatMap((source) => {
        const bounds = inkBounds(source)
        return bounds ? [{ source, ...bounds }] : []
    })
    if (pieces.length === 0) throw new Error('Empty question crop')
    const width = Math.max(...pieces.map((piece) => piece.source.width))
    const x = Math.max(0, Math.min(...pieces.map((piece) => piece.left)) - padding)
    const right = Math.min(width, Math.max(...pieces.map((piece) => piece.right)) + padding + 1)
    const rows = pieces.map((piece) => {
        const y = Math.max(0, piece.top - padding)
        return { source: piece.source, y, height: Math.min(piece.source.height, piece.bottom + padding + 1) - y }
    })
    image.width = right - x
    image.height = rows.reduce((total, row) => total + row.height, 0)
    const context = image.getContext('2d')
    if (!context) throw new Error('Canvas unavailable')
    let offset = 0
    for (const row of rows) {
        context.drawImage(row.source, x, row.y, image.width, row.height, 0, offset, image.width, row.height)
        offset += row.height
    }
}

function inkBounds(source: HTMLCanvasElement) {
    const { width, height } = source
    const context = source.getContext('2d')
    if (!context) throw new Error('Canvas unavailable')
    const pixels = context.getImageData(0, 0, width, height).data
    let top = height
    let bottom = -1
    let left = width
    let right = -1
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const offset = (y * width + x) * 4
            if (pixels[offset + 3] && Math.min(pixels[offset], pixels[offset + 1], pixels[offset + 2]) < 220) {
                top = Math.min(top, y)
                bottom = Math.max(bottom, y)
                left = Math.min(left, x)
                right = Math.max(right, x)
            }
        }
    }
    return bottom < top ? null : { top, bottom, left, right }
}

function PdfPage({ pdf, number, onShown }: { pdf: PDFDocumentProxy; number: number; onShown?: () => void }) {
    const host = useRef<HTMLDivElement>(null)
    const reportShown = useEffectEvent(() => onShown?.())
    const [visible, setVisible] = useState(false)
    const [aspectRatio, setAspectRatio] = useState('210 / 297')
    const [failed, setFailed] = useState(false)

    useEffect(() => {
        const element = host.current
        if (!element) return
        const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), {
            root: element.closest('.exam-review-viewport'),
            rootMargin: '360px 0px',
        })
        observer.observe(element)
        return () => observer.disconnect()
    }, [])

    useEffect(() => {
        const element = host.current
        if (!visible || !element) return
        let active = true
        let task: RenderTask | undefined
        const canvas = document.createElement('canvas')
        canvas.setAttribute('role', 'img')
        canvas.setAttribute('aria-label', `Trang ${number} của đề gốc`)

        async function render() {
            const page = await pdf.getPage(number)
            if (!active || !element) return
            const original = page.getViewport({ scale: 1 })
            const viewport = page.getViewport({ scale: 1600 / Math.max(original.width, original.height) })
            setAspectRatio(`${viewport.width} / ${viewport.height}`)
            canvas.width = Math.ceil(viewport.width)
            canvas.height = Math.ceil(viewport.height)
            task = page.render({ canvas, viewport })
            await task.promise
            if (!active) return
            element.append(canvas)
            reportShown()
        }

        void render().catch(() => {
            if (!active) return
            setFailed(true)
            reportShown()
        })
        return () => {
            active = false
            task?.cancel()
            canvas.remove()
            canvas.width = canvas.height = 0
        }
    }, [number, pdf, visible])

    return (
        <div className="exam-review-pdf-page" ref={host} style={{ aspectRatio }}>
            {failed && <p className="exam-review-source-message">Chưa hiển thị được trang {number}.</p>}
        </div>
    )
}
