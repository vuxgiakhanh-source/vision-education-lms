'use client'

import { useEffect, useRef, useState } from 'react'
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from 'pdfjs-dist'

export function usePdfDocument(pdfUrl: string) {
    const [pdf, setPdf] = useState<PDFDocumentProxy>()
    const [failed, setFailed] = useState(false)

    useEffect(() => {
        let active = true
        let task: PDFDocumentLoadingTask | undefined

        async function open() {
            const { getDocument, GlobalWorkerOptions } = await import('pdfjs-dist')
            if (!active) return
            GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).href
            task = getDocument({ url: pdfUrl })
            const loaded = await task.promise
            if (active) setPdf(loaded)
        }

        void open().catch(() => { if (active) setFailed(true) })
        return () => {
            active = false
            void task?.destroy().catch(() => {})
        }
    }, [pdfUrl])

    return { pdf, failed }
}

export function TeacherPdfPages({ document, jump }: {
    document: ReturnType<typeof usePdfDocument>
    jump: { page: number } | null
}) {
    const { pdf, failed } = document
    const pages = useRef<HTMLDivElement>(null)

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

    return (
        <div className="exam-review-source" ref={pages}>
            {Array.from({ length: pdf.numPages }, (_, index) => (
                <PdfPage key={index} pdf={pdf} number={index + 1} />
            ))}
        </div>
    )
}

export function TeacherPdfQuestionImage({ pdf, pageNumber, top, nextTop, questionNumber }: {
    pdf?: PDFDocumentProxy
    pageNumber: number
    top: number
    nextTop?: number
    questionNumber: number
}) {
    const host = useRef<HTMLDivElement>(null)
    const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading')

    useEffect(() => {
        const element = host.current
        if (!pdf || !element) return
        let active = true
        let task: RenderTask | undefined
        const canvas = document.createElement('canvas')
        const image = document.createElement('canvas')
        image.setAttribute('role', 'img')
        image.setAttribute('aria-label', `Ảnh gốc câu ${questionNumber}, trang ${pageNumber}`)

        async function render() {
            if (!pdf || !element) return
            const page = await pdf.getPage(pageNumber)
            if (!active) return
            const original = page.getViewport({ scale: 1 })
            const scale = 1300 / Math.max(original.width, original.height)
            const viewport = page.getViewport({ scale })
            // Bộ đọc trả vị trí tính từ mép trên. Chừa lề nhỏ để giữ dấu và số câu.
            const start = Math.max(0, top - 8)
            const end = Math.min(original.height, nextTop !== undefined && nextTop > top ? nextTop - 4 : original.height)
            if (end <= start) throw new Error('Invalid question bounds')
            canvas.width = Math.ceil(viewport.width)
            canvas.height = Math.ceil((end - start) * scale)
            task = page.render({ canvas, viewport, transform: [1, 0, 0, 1, 0, -start * scale] })
            await task.promise
            if (active) {
                trimQuestionWhitespace(canvas, image, Math.ceil(scale * 5))
                element.append(image)
                setStatus('ready')
            }
        }

        void render().catch(() => { if (active) setStatus('failed') })
        return () => {
            active = false
            task?.cancel()
            image.remove()
        }
    }, [pdf, pageNumber, top, nextTop, questionNumber])

    return (
        <div className="exam-review-pdf-question-image" ref={host}>
            {status === 'loading' && <p className="exam-review-note">Đang lấy ảnh câu từ PDF…</p>}
            {status === 'failed' && <p className="exam-review-note">Chưa hiển thị được ảnh câu. Mở trang gốc để kiểm tra.</p>}
        </div>
    )
}

function trimQuestionWhitespace(source: HTMLCanvasElement, image: HTMLCanvasElement, padding: number) {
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
    if (bottom < top) throw new Error('Empty question crop')
    const x = Math.max(0, left - padding)
    const y = Math.max(0, top - padding)
    image.width = Math.min(width, right + padding + 1) - x
    image.height = Math.min(height, bottom + padding + 1) - y
    image.getContext('2d')?.drawImage(source, x, y, image.width, image.height, 0, 0, image.width, image.height)
}

function PdfPage({ pdf, number }: { pdf: PDFDocumentProxy; number: number }) {
    const host = useRef<HTMLDivElement>(null)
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
            if (active) element.append(canvas)
        }

        void render().catch(() => { if (active) setFailed(true) })
        return () => {
            active = false
            task?.cancel()
            canvas.remove()
        }
    }, [number, pdf, visible])

    return (
        <div className="exam-review-pdf-page" ref={host} style={{ aspectRatio }}>
            {failed && <p className="exam-review-source-message">Chưa hiển thị được trang {number}.</p>}
        </div>
    )
}
