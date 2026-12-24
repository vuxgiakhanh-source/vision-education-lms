import { primaryButton, secondaryButton } from '../../../../../../components/buttonClasses'
import { PencilLine } from 'lucide-react'
import { DialogHead } from '../../../../../../components/DialogHead'
import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import type { ExamAnswers, PaperAnswer } from '../services/reviewPaperService'

function display(answer: PaperAnswer) {
    if (typeof answer === 'string') return answer
    if (Array.isArray(answer)) return answer.join(' / ')
    return Object.entries(answer).map(([k, v]) => k + ') ' + (v ? 'Đ' : 'S')).join(' · ')
}

export function TeacherAnswerConfirmation({ paper, changed, onBack, onConfirm }: {
    paper: ExamAnswers
    changed: Record<string, PaperAnswer>
    onBack: () => void
    onConfirm: () => void
}) {
    const ref = useRef<HTMLDialogElement>(null)
    useEffect(() => {
        const dialog = ref.current!
        dialog.showModal()
        return () => dialog.close()
    }, [])
    return createPortal(
        <dialog ref={ref} aria-labelledby="exam-answer-confirm" onCancel={onBack}
            className="m-auto w-[min(32rem,94vw)] rounded-2xl border border-blue-100 bg-white text-[#142d52] shadow-xl backdrop:bg-slate-950/40">
            <div className="flex max-h-[90dvh] flex-col text-sm">
                <DialogHead icon={PencilLine} title="Xác nhận sửa đáp án" id="exam-answer-confirm" note={paper.exam_title} onClose={onBack} />
                <div className="overflow-auto px-5">
                    <table className="w-full table-fixed text-left wrap-anywhere">
                        <thead className="sticky top-0 bg-[#edf3fc]"><tr>
                            <th className="w-1/5 p-2">Câu</th><th className="p-2">Đáp án cũ</th><th className="p-2">Đáp án mới</th>
                        </tr></thead>
                        <tbody>{Object.entries(changed).map(([id, answer]) => <tr key={id} className="border-b border-blue-100">
                            <th className="p-2">{id}</th><td className="p-2">{display(paper.answers[id])}</td>
                            <td className="p-2 font-semibold text-[#18569a]">{display(answer)}</td>
                        </tr>)}</tbody>
                    </table>
                </div>
                <div className="space-y-2 p-5">
                    <p><strong>{paper.submitted} bài đã nộp.</strong> Chỉ áp dụng cho kỳ thi này. Đề gốc và các kỳ khác được giữ nguyên.</p>
                    {paper.released && <p className="rounded-xl bg-amber-50 p-3 text-amber-900">Đã công bố điểm. Học sinh có điểm thay đổi sẽ nhận được thông báo.</p>}
                </div>
                <footer className="flex justify-end gap-2 border-t border-blue-100 p-4 font-semibold">
                    <button type="button" className={secondaryButton} onClick={onBack}>Quay lại</button>
                    <button type="button" className={primaryButton} onClick={onConfirm}>
                        {paper.submitted ? 'Lưu và chấm lại' : 'Lưu đáp án'}
                    </button>
                </footer>
            </div>
        </dialog>, document.body)
}
