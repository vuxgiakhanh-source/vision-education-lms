import { Check } from 'lucide-react'

export function ExamQuestionStrip({ questions, currentIndex, onSelect, completedLabel = 'Đã duyệt', warnings }: {
    /** Cảnh báo của cả phần: hiện câu đầu cho gọn, rê chuột để đọc đủ. */
    warnings?: string[]
    questions: { number: number; reviewed: boolean; visited?: boolean }[]
    currentIndex: number
    onSelect: (index: number) => void
    completedLabel?: string
}) {
    const reviewedCount = questions.filter((question) => question.reviewed).length

    return (
        <div className="exam-review-question-controls">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 flex-wrap gap-1.5">{warnings?.map(warning => <span key={warning} title={warning}
                    className="rounded-full bg-[#fff0d6] px-2.5 py-1 text-[.8rem] font-semibold text-[#7a4300]">{warning.split(/[.;] /)[0].replace(/\.$/, '')}</span>)}</div>
                <p className="exam-review-question-progress ml-auto" role="status" aria-atomic="true">
                    {completedLabel} <strong>{reviewedCount}/{questions.length}</strong>
                </p>
            </div>
            <nav className="exam-review-question-grid" aria-label="Chọn câu để đối chiếu">
                {questions.map(({ number, reviewed, visited }, index) => (
                    <button key={index} className="exam-button" type="button" aria-current={index === currentIndex || undefined}
                        data-reviewed={reviewed || undefined} data-unanswered={(visited && !reviewed) || undefined} onClick={() => onSelect(index)}>
                        <span className="sr-only">Câu </span>{number}
                        {reviewed && (
                            <>
                                <span className="exam-review-question-check"><Check aria-hidden="true" /></span>
                                <span className="sr-only"> {completedLabel}</span>
                            </>
                        )}
                        {visited && !reviewed && (
                            <>
                                <span className="exam-review-question-check exam-review-question-unanswered" aria-hidden="true">!</span>
                                <span className="sr-only"> Chưa đủ đáp án</span>
                            </>
                        )}
                    </button>
                ))}
            </nav>
        </div>
    )
}
