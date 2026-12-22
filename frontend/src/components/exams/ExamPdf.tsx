'use client'

import { ChevronLeft, ChevronRight, ExternalLink } from 'lucide-react'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import type { PDFDocumentLoadingTask, PDFDocumentProxy, PDFWorker, RenderTask } from 'pdfjs-dist'

const pageButton = 'grid size-10 cursor-pointer place-items-center rounded-lg border border-slate-200 bg-white text-slate-700 disabled:cursor-default disabled:opacity-40'

type PdfState = { url: string; document: PDFDocumentProxy | null } | 'loading' | 'failed'

async function pdfViewer() {
    const viewer = await import('pdfjs-dist')
    viewer.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).href
    return viewer
}

// A spare worker contains no document. Only hand it to one viewer, after the file is authorized.
let spare: { worker: PDFWorker; timer: number } | undefined

export async function preparePdfViewer() {
    const { PDFWorker } = await pdfViewer()
    if (spare) return
    const worker = new PDFWorker()
    const timer = window.setTimeout(discard, 12 * 60_000)
    function discard() {
        if (spare?.worker !== worker) return
        spare = undefined
        window.clearTimeout(timer)
        worker.destroy()
    }
    spare = { worker, timer }
    await worker.promise.catch(discard)
}

// onFailed: không tải hoặc không mở được tệp, để nơi gọi chuyển sang cách xem khác (ví dụ xem từng câu).
export function ExamPdf({ loadPdf, initialPage = 1, allowExternal = true, allowZoom = false, onFailed }: {
    initialPage?: number
    loadPdf: (signal: AbortSignal) => Promise<Blob>
    allowExternal?: boolean
    allowZoom?: boolean
    onFailed?: () => void
}) {
    const [pdf, setPdf] = useState<PdfState>('loading')
    const reportFailed = useEffectEvent(() => onFailed?.())
    const [revision, setRevision] = useState(0)
    const [pageNumber, setPageNumber] = useState(1)
    const [zoomed, setZoomed] = useState(false)

    useEffect(() => {
        const controller = new AbortController()
        let url: string | undefined
        let task: PDFDocumentLoadingTask | undefined
        let worker: PDFWorker | undefined

        async function load() {
            const [file, { getDocument }] = await Promise.all([
                loadPdf(controller.signal),
                pdfViewer(),
            ])
            if (controller.signal.aborted) return
            url = URL.createObjectURL(file)
            const data = new Uint8Array(await file.arrayBuffer())
            if (controller.signal.aborted) return
            try {
                if (spare) {
                    worker = spare.worker
                    window.clearTimeout(spare.timer)
                    spare = undefined
                }
                task = getDocument({ data, worker })
                const document = await task.promise
                if (!controller.signal.aborted) {
                    setPageNumber(Math.min(initialPage, document.numPages))
                    setPdf({ url, document })
                }
            } catch {
                if (controller.signal.aborted) return
                setPdf({ url, document: null })
                if (!allowExternal) reportFailed()
            }
        }

        void load().catch(() => {
            if (controller.signal.aborted) return
            setPdf('failed')
            reportFailed()
        })
        return () => {
            controller.abort()
            if (url) URL.revokeObjectURL(url)
            // PDF.js destroys its own workers, but callers must dispose of a supplied one.
            if (task) void task.destroy().catch(() => {}).finally(() => worker?.destroy())
            else worker?.destroy()
        }
    }, [loadPdf, revision, allowExternal, initialPage])

    if (pdf === 'loading') return <p role="status" className="py-10 text-center text-sm text-slate-600">Đang tải đề PDF…</p>
    if (pdf === 'failed' || (!allowExternal && !pdf.document)) return (
        <div className="p-6" role="alert">
            <p className="text-sm text-rose-700">Không tải được đề PDF. Bạn có thể thử tải lại ngay trong lượt này.</p>
            <button type="button" className="mt-3 rounded-lg bg-blue-50 px-4 py-2 text-sm font-semibold text-blue-800" onClick={() => {
                setPdf('loading')
                setRevision(count => count + 1)
            }}>Tải lại đề</button>
        </div>
    )

    return (
        <>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-2">
                {pdf.document && (
                    <div className="flex items-center gap-2">
                        <button type="button" className={pageButton} aria-label="Trang trước" disabled={pageNumber <= 1}
                            onClick={() => setPageNumber(number => number - 1)}><ChevronLeft size={18} aria-hidden="true" /></button>
                        <span className="px-1 text-sm font-semibold text-slate-700" aria-live="polite">Trang {pageNumber} / {pdf.document.numPages}</span>
                        <button type="button" className={pageButton} aria-label="Trang sau" disabled={pageNumber >= pdf.document.numPages}
                            onClick={() => setPageNumber(number => number + 1)}><ChevronRight size={18} aria-hidden="true" /></button>
                    </div>
                )}
                {allowZoom && pdf.document && <button type="button" aria-pressed={zoomed}
                    className="min-h-10 rounded-lg border border-slate-200 px-3 text-sm font-semibold text-slate-700"
                    onClick={() => setZoomed(value => !value)}>
                    {zoomed ? 'Vừa khung' : 'Phóng trang'}
                </button>}
                {allowExternal && <a href={pdf.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center gap-2 rounded-lg px-2 text-sm font-semibold text-blue-800 hover:bg-blue-50">
                    <ExternalLink size={16} aria-hidden="true" />Mở PDF trong tab mới
                </a>}
            </div>
            {pdf.document
                ? <ExamPdfPage key={pageNumber} document={pdf.document} number={pageNumber} allowExternal={allowExternal} zoomed={allowZoom && zoomed} />
                : <p role="status" className="p-5 text-sm text-slate-600">PDF đã tải. Dùng nút mở trong tab mới để xem đề.</p>}
        </>
    )
}

function ExamPdfPage({ document, number, allowExternal, zoomed }: {
    document: PDFDocumentProxy; number: number; allowExternal: boolean; zoomed: boolean
}) {
    const canvas = useRef<HTMLCanvasElement>(null)
    const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading')

    useEffect(() => {
        const target = canvas.current
        if (!target) return
        let active = true
        let task: RenderTask | undefined

        let release: (() => void) | undefined
        async function render(target: HTMLCanvasElement) {
            const page = await document.getPage(number)
            if (!active) {
                page.cleanup()
                return
            }
            release = () => { page.cleanup() }
            const original = page.getViewport({ scale: 1 })
            const viewport = page.getViewport({ scale: 1600 / Math.max(original.width, original.height) })
            target.width = Math.ceil(viewport.width)
            target.height = Math.ceil(viewport.height)
            task = page.render({ canvas: target, viewport })
            await task.promise
            if (active) setState('ready')
        }

        void render(target).catch(() => { if (active) setState('failed') })
        return () => {
            active = false
            task?.cancel()
            release?.()
            target.width = target.height = 0
        }
    }, [document, number])

    return (
        <div className="overflow-x-auto bg-slate-100 p-2 sm:p-5" tabIndex={zoomed ? 0 : undefined}
            role={zoomed ? 'region' : undefined} aria-label={zoomed ? 'Trang đề đã phóng to, có thể cuộn ngang' : undefined}>
            {state === 'loading' && <p role="status" className="py-8 text-center text-sm text-slate-600">Đang hiển thị trang {number}…</p>}
            {state === 'failed' && <p role="alert" className="p-4 text-sm text-rose-700">Chưa hiển thị được trang này.{allowExternal && ' Bạn có thể mở PDF trong tab mới.'}</p>}
            <canvas ref={canvas} hidden={state !== 'ready'} role="img" aria-label={`Trang ${number} của đề thi`}
                className={`mx-auto h-auto bg-white shadow-sm ${zoomed ? 'w-[175%] max-w-none' : 'w-full max-w-3xl'}`} />
        </div>
    )
}
