import { primaryButton, secondaryButton } from '../../../../../components/buttonClasses'
import { DialogHead } from '../../../../../components/DialogHead'
import { ArrowLeftRight, FileText, Layers } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useLiveRevision } from '../../../../../lib/useLiveRevision'
import { listExamBankChoices, type ExamBankChoice } from '../../exam_bank/services/examBankService'

/** Nguồn đề "Chọn từ Kho đề & câu hỏi": đề đang gắn và hộp chọn đề trong kho. */
export function usePaperChoices() {
    const [papers, setPapers] = useState<ExamBankChoice[] | 'loading' | 'failed'>('loading')
    const live = useLiveRevision(true, 'papers')
    useEffect(() => {
        const controller = new AbortController()
        listExamBankChoices(controller.signal)
            .then(data => {
                if (!controller.signal.aborted) setPapers(data)
            })
            .catch(() => {
                if (!controller.signal.aborted) setPapers('failed')
            })
        return () => controller.abort()
    }, [live])

    return papers
}

export function TeacherExamPaperPicker({ papers, paperId, attachedTitle, invalidMessage, confirmDiscardReview, onPick }: {
    papers: ReturnType<typeof usePaperChoices>
    paperId: number | null
    attachedTitle?: string
    /** Lời nhắn khi đề đang gắn không dùng được nữa. */
    invalidMessage: string | null
    confirmDiscardReview: () => Promise<boolean>
    onPick: (paperId: number | null) => void
}) {
    const [paperToPick, setPaperToPick] = useState<number | null>(null)
    const picker = useRef<HTMLDialogElement>(null)
    const selectionUnavailable = Array.isArray(papers) && paperToPick !== null &&
        !papers.some(paper => paper.paper_id === paperToPick)
    const selectedPaper = Array.isArray(papers) ? papers.find((paper) => paper.paper_id === paperId) : undefined
    const paperTitle = selectedPaper?.title ?? attachedTitle ?? (paperId ? `Đề đã chọn (${paperId})` : 'Chưa chọn đề')

    function openPicker() {
        setPaperToPick(paperId)
        picker.current?.showModal()
    }

    return (
        <>
            <div className="exam-wizard-paper" data-invalid={invalidMessage !== null || undefined}>
                <div className="exam-wizard-paper-copy">
                    <span className="exam-icon"><FileText aria-hidden="true" /></span>
                    <div>
                        <strong id="exam-event-paper-title">{paperTitle}</strong>
                        <p className={invalidMessage !== null ? 'exam-wizard-error' : undefined}>
                            {invalidMessage ?? (paperId ? 'Đề đã gắn vào bản nháp.' : 'Chọn một đề từ kho đề.')}
                        </p>
                    </div>
                </div>
                <div className="exam-wizard-paper-actions">
                    <button className="exam-button" type="button" onClick={openPicker}>
                        <ArrowLeftRight aria-hidden="true" />
                        {paperId ? 'Đổi đề' : 'Chọn đề'}
                    </button>
                </div>
            </div>
            <dialog className="exam-card exam-fields exam-paper-picker" ref={picker} aria-labelledby="exam-paper-picker-title">
                <DialogHead icon={Layers} title="Chọn đề từ Kho đề" id="exam-paper-picker-title" flush />
                <label>
                    Đề trong kho
                    <select value={paperToPick ?? ''} disabled={!Array.isArray(papers)}
                        onChange={(event) => setPaperToPick(event.target.value ? Number(event.target.value) : null)}>
                        <option value="">
                            {papers === 'loading' ? 'Đang tải Kho đề…' : papers === 'failed' ? 'Chưa tải được Kho đề' : 'Chọn đề đã lưu'}
                        </option>
                        {paperToPick !== null && (!Array.isArray(papers) || !papers.some((paper) => paper.paper_id === paperToPick)) && (
                            <option value={paperToPick}>Đề đã chọn ({paperToPick})</option>
                        )}
                        {Array.isArray(papers) && papers.map((paper) => (
                            <option value={paper.paper_id} key={paper.paper_id}>{paper.title}</option>
                        ))}
                    </select>
                </label>
                <div className="exam-paper-picker-actions">
                    <button type="button" className={secondaryButton} onClick={() => picker.current?.close()}>Hủy</button>
                    <button type="button" className={primaryButton} disabled={!Array.isArray(papers) || selectionUnavailable} onClick={async () => {
                        if (!await confirmDiscardReview()) return
                        onPick(paperToPick)
                        picker.current?.close()
                    }}>
                        Dùng đề này
                    </button>
                </div>
            </dialog>
        </>
    )
}
