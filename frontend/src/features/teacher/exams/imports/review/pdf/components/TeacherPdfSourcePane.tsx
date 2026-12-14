import { ChevronLeft, ExternalLink } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { TeacherPdfPages, type usePdfDocument } from '../../components/TeacherPdfPages'

/** Cột trái màn duyệt PDF: nút quay lại, mở PDF ở tab mới và các trang đề gốc. */
export function TeacherPdfSourcePane({ pdfUrl, document, jump, open, backLabel, backDisabled, onBack }: {
    pdfUrl: string
    document: ReturnType<typeof usePdfDocument>
    jump: { page: number } | null
    open: boolean
    backLabel: string
    backDisabled: boolean
    onBack: () => void
}) {
    const backButton = useRef<HTMLButtonElement>(null)
    useEffect(() => { if (open) backButton.current?.focus() }, [open])
    return (
        <section className="exam-card exam-review-pane" aria-labelledby="exam-review-source-title">
            <header className="exam-review-toolbar">
                <div className="exam-review-source-heading">
                    <button ref={backButton} className="exam-button" type="button" aria-label={backLabel} title={backLabel}
                        disabled={backDisabled} onClick={onBack}>
                        <ChevronLeft aria-hidden="true" />
                    </button>
                    <h2 id="exam-review-source-title">Đề gốc</h2>
                </div>
                <a className="exam-button" href={pdfUrl} target="_blank" rel="noopener" aria-label="Mở PDF trong tab mới" title="Mở PDF trong tab mới">
                    <ExternalLink aria-hidden="true" />
                </a>
            </header>
            <div className="exam-review-viewport" role="region" tabIndex={0} aria-label="Nội dung đề gốc">
                {open && <TeacherPdfPages document={document} jump={jump} />}
            </div>
        </section>
    )
}
