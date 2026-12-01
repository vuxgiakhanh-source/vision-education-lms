import { Trash2 } from 'lucide-react'
import { useState } from 'react'
import type { ReviewPaperQuestion } from './reviewPaperService'

const questionKinds = {
    multiple_choice: 'Trắc nghiệm',
    true_false: 'Đúng/Sai',
    short_answer: 'Trả lời ngắn',
}

export type WorksheetQuestionKind = keyof typeof questionKinds

export function TeacherPdfWorksheetPart({ id, index, initialKind = 'multiple_choice', initialAnswers = [], onCount, onRemove }: {
    id: number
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
                    <select name={`${id}:kind`} value={kind} onChange={(event) => {
                        setKind(event.target.value as WorksheetQuestionKind)
                        resetAnswers((version) => version + 1)
                    }}>
                        {Object.entries(questionKinds).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                    </select>
                </label>
                <label>
                    Số câu
                    <input type="number" name={`${id}:count`} min={1} max={200} step={1} inputMode="numeric" defaultValue={initialAnswers.length || ''} onChange={(event) => {
                        const field = event.currentTarget
                        if (field.validity.badInput || (field.value && !field.validity.valid)) return
                        if (!field.value) return
                        const next = field.valueAsNumber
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
                    <summary>Nhập đáp án</summary>
                    <div className="exam-review-pdf-answer-grid" key={answerVersion}>
                        {Array.from({ length: count }, (_, question) => (
                            <AnswerField key={question} name={`${id}:${question + 1}`} number={question + 1}
                                kind={kind} initialAnswers={answerVersion === 0 ? initialAnswers[question] : undefined} />
                        ))}
                    </div>
                </details>
            )}
        </fieldset>
    )
}

function AnswerField({ name, number, kind, initialAnswers = [] }: {
    name: string
    number: number
    kind: WorksheetQuestionKind
    initialAnswers?: string[]
}) {
    const [slots, setSlots] = useState(initialAnswers.length || statementLabels.length)

    if (kind === 'true_false') return (
        <fieldset className="exam-review-pdf-true-false">
            <legend>Câu {number}</legend>
            <label>
                Số ý
                <input type="number" name={`${name}:slots`} required min={1} max={statementLabels.length} step={1} defaultValue={slots} onChange={(event) => {
                    if (event.currentTarget.value && event.currentTarget.validity.valid) setSlots(event.currentTarget.valueAsNumber)
                }} />
            </label>
            <div className="exam-review-pdf-answer-grid">
                {Array.from({ length: slots }, (_, index) => (
                    <AnswerSelect key={index} name={`${name}:${statementLabels[index]}`}
                        label={`Ý ${statementLabels[index]}`} options={['Đúng', 'Sai']} initialAnswer={initialAnswers[index]} />
                ))}
            </div>
        </fieldset>
    )
    if (kind === 'multiple_choice') return <AnswerSelect name={name} label={`Câu ${number}`} options={['A', 'B', 'C', 'D']} initialAnswer={initialAnswers[0]} />
    return <label>Câu {number}<input type="text" name={name} placeholder="Đáp án" maxLength={50} defaultValue={initialAnswers[0]} /></label>
}

const statementLabels = ['a', 'b', 'c', 'd']

function AnswerSelect({ name, label, options, initialAnswer = '' }: { name: string; label: string; options: string[]; initialAnswer?: string }) {
    return (
        <label>
            {label}
            <select name={name} defaultValue={initialAnswer}>
                <option value="">Chọn</option>
                {options.map((option) => <option key={option}>{option}</option>)}
            </select>
        </label>
    )
}

export function readPdfWorksheetQuestions(data: FormData, id: number, count: number): ReviewPaperQuestion[] {
    const kind = data.get(`${id}:kind`)
    if (kind !== 'multiple_choice' && kind !== 'true_false' && kind !== 'short_answer') {
        throw new Error('Chọn loại câu cho phần này.')
    }
    return Array.from({ length: count }, (_, index) => {
        const number = index + 1
        const name = `${id}:${number}`
        if (kind !== 'true_false') {
            return { number, type: kind, answer: String(data.get(name) ?? '').trim() || null }
        }
        const slots = Number(data.get(`${name}:slots`))
        if (!Number.isInteger(slots) || slots < 1 || slots > statementLabels.length) {
            throw new Error(`Câu ${number}: Số ý đúng/sai phải từ 1 đến 4.`)
        }
        const statements = statementLabels.slice(0, slots)
        const values = statements.map(label => data.get(`${name}:${label}`))
        const answered = values.filter(Boolean).length
        if (answered > 0 && answered < statements.length) {
            throw new Error(`Câu ${number}: Điền đủ các ý đúng/sai hoặc để trống toàn bộ câu.`)
        }
        return {
            number, type: kind, statements,
            answer: answered ? Object.fromEntries(statements.map((label, i) => [label, values[i] === 'Đúng'])) : null,
        }
    })
}
