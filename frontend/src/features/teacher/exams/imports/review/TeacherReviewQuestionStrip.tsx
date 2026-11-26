import { Check } from 'lucide-react'
import type { Ref } from 'react'

export function TeacherReviewQuestionStrip({ questions, currentIndex, onSelect, stripRef }: {
    questions: { number: number; reviewed: boolean }[]
    currentIndex: number
    onSelect: (index: number) => void
    stripRef?: Ref<HTMLElement>
}) {
    const reviewedCount = questions.filter((question) => question.reviewed).length

    return (
        <div className="exam-review-question-controls">
            <p className="exam-review-question-progress" role="status" aria-atomic="true">
                Đã duyệt <strong>{reviewedCount}/{questions.length}</strong>
            </p>
            <nav className="exam-review-pdf-question-strip" aria-label="Chọn câu để đối chiếu" ref={stripRef}>
                {questions.map(({ number, reviewed }, index) => (
                    <button key={index} className="exam-button" type="button" aria-current={index === currentIndex || undefined}
                        data-reviewed={reviewed || undefined} onClick={() => onSelect(index)}>
                        Câu {number}
                        {reviewed && (
                            <>
                                <span className="exam-review-question-check"><Check aria-hidden="true" /></span>
                                <span className="sr-only"> Đã duyệt</span>
                            </>
                        )}
                    </button>
                ))}
            </nav>
        </div>
    )
}
