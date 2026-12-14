import { Check } from 'lucide-react'

export function TeacherReviewQuestionStrip({ questions, currentIndex, onSelect, completedLabel = 'Đã duyệt' }: {
    questions: { number: number; reviewed: boolean; visited?: boolean }[]
    currentIndex: number
    onSelect: (index: number) => void
    completedLabel?: string
}) {
    const reviewedCount = questions.filter((question) => question.reviewed).length

    return (
        <div className="exam-review-question-controls">
            <p className="exam-review-question-progress" role="status" aria-atomic="true">
                {completedLabel} <strong>{reviewedCount}/{questions.length}</strong>
            </p>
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
