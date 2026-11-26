import { Trash2 } from 'lucide-react'
import { useState } from 'react'

const questionKinds = {
    multiple_choice: 'Trắc nghiệm',
    true_false: 'Đúng/Sai',
    short_answer: 'Trả lời ngắn',
    essay: 'Tự luận',
}

export type WorksheetQuestionKind = keyof typeof questionKinds

export function TeacherPdfWorksheetPart({ index, initialKind = 'multiple_choice', initialAnswers = [], onCount, onRemove }: {
    index: number
    initialKind?: WorksheetQuestionKind
    initialAnswers?: string[][]
    onCount: (count: number) => void
    onRemove?: () => void
}) {
    const [kind, setKind] = useState<WorksheetQuestionKind>(initialKind)
    const [count, setCount] = useState(initialAnswers.length)
    const [answerVersion, resetAnswers] = useState(0)

    return (
        <fieldset className="exam-review-pdf-part">
            <legend>Phần {index + 1}</legend>
            <div className="exam-review-pdf-fields">
                <label>
                    Loại câu
                    <select value={kind} onChange={(event) => {
                        setKind(event.target.value as WorksheetQuestionKind)
                        resetAnswers((version) => version + 1)
                    }}>
                        {Object.entries(questionKinds).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                    </select>
                </label>
                <label>
                    Số câu
                    <input type="number" min={1} max={200} step={1} inputMode="numeric" defaultValue={initialAnswers.length || ''} onChange={(event) => {
                        const field = event.currentTarget
                        if (field.validity.badInput || (field.value && !field.validity.valid)) return
                        const next = field.value ? field.valueAsNumber : 0
                        setCount(next)
                        onCount(next)
                    }} />
                </label>
                {onRemove && (
                    <button className="exam-button exam-review-danger" type="button" aria-label={`Bỏ phần ${index + 1}`} onClick={onRemove}>
                        <Trash2 aria-hidden="true" />
                    </button>
                )}
            </div>
            {count === 0 ? <p className="exam-review-note">Nhập số câu để tạo phiếu cho phần này.</p> : (
                <details className="exam-review-pdf-answers">
                    <summary>{kind === 'essay' ? 'Phiếu tự luận' : 'Nhập đáp án'}</summary>
                    {kind === 'essay' ? <p className="exam-review-note">Phần tự luận chỉ cần khai số câu.</p> : (
                        <div className="exam-review-pdf-answer-grid" key={answerVersion}>
                            {Array.from({ length: count }, (_, question) => (
                                <AnswerField key={question} number={question + 1} kind={kind} initialAnswers={answerVersion === 0 ? initialAnswers[question] : undefined} />
                            ))}
                        </div>
                    )}
                </details>
            )}
        </fieldset>
    )
}

function AnswerField({ number, kind, initialAnswers = [] }: { number: number; kind: Exclude<WorksheetQuestionKind, 'essay'>; initialAnswers?: string[] }) {
    const [slots, setSlots] = useState(initialAnswers.length || 4)

    if (kind === 'true_false') return (
        <fieldset className="exam-review-pdf-true-false">
            <legend>Câu {number}</legend>
            <label>
                Số ý
                <input type="number" min={1} max={26} step={1} defaultValue={initialAnswers.length || 4} onChange={(event) => {
                    if (event.currentTarget.value && event.currentTarget.validity.valid) setSlots(event.currentTarget.valueAsNumber)
                }} />
            </label>
            <div className="exam-review-pdf-answer-grid">
                {Array.from({ length: slots }, (_, index) => (
                    <AnswerSelect key={index} label={`Ý ${String.fromCharCode(97 + index)}`} options={['Đúng', 'Sai']} initialAnswer={initialAnswers[index]} />
                ))}
            </div>
        </fieldset>
    )
    if (kind === 'multiple_choice') return <AnswerSelect label={`Câu ${number}`} options={['A', 'B', 'C', 'D']} initialAnswer={initialAnswers[0]} />
    return <label>Câu {number}<input type="text" placeholder="Đáp án" defaultValue={initialAnswers[0]} /></label>
}

function AnswerSelect({ label, options, initialAnswer = '' }: { label: string; options: string[]; initialAnswer?: string }) {
    return (
        <label>
            {label}
            <select defaultValue={initialAnswer}>
                <option value="">Chọn</option>
                {options.map((option) => <option key={option}>{option}</option>)}
            </select>
        </label>
    )
}
