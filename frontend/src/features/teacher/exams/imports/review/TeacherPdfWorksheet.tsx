import { Trash2 } from 'lucide-react'
import { numberOccurrences } from '../../../../../lib/numberOccurrences'
import { TeacherReviewSectionPoints, TeacherReviewTrueFalseScoring } from './TeacherReviewSectionScoring'
import type { ReviewPaperQuestion } from './reviewPaperService'
import type { ReviewPartScore, ReviewPartScoring } from './reviewScoring'

const questionKinds = {
    multiple_choice: 'Trắc nghiệm',
    true_false: 'Đúng/Sai',
    short_answer: 'Trả lời ngắn',
}

export type WorksheetQuestionKind = keyof typeof questionKinds

export function TeacherPdfWorksheetPart({ id, index, kind, count, numbers, answers = [], statementCounts, scoring, onCount, onKind, onStatements, onScore, onRemove }: {
    id: number
    index: number
    kind?: WorksheetQuestionKind
    count: number
    numbers?: number[]
    answers?: string[][]
    statementCounts?: Record<number, number>
    scoring: ReviewPartScoring
    onCount: (count: number) => void
    onKind: (kind: WorksheetQuestionKind) => void
    onStatements: (question: number, count: number) => void
    onScore: (score: ReviewPartScore) => void
    onRemove?: () => void
}) {
    const questionNumbers = Array.from({ length: count }, (_, index) => worksheetQuestionNumber(index, numbers))
    const occurrences = numberOccurrences(questionNumbers)
    return (
        <fieldset className="exam-review-pdf-part">
            <legend>Phần {index + 1}</legend>
            <div className="exam-review-pdf-fields">
                <label>
                    Loại câu
                    <select name={`${id}:kind`} value={kind ?? ''} onChange={event => onKind(event.target.value as WorksheetQuestionKind)}>
                        <option value="" disabled>Chọn loại câu</option>
                        {Object.entries(questionKinds).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                    </select>
                </label>
                <label>
                    Số câu
                    <input type="number" name={`${id}:count`} min={1} max={200} step={1} inputMode="numeric" defaultValue={count || ''} onChange={(event) => {
                        const field = event.currentTarget
                        if (field.validity.badInput || (field.value && !field.validity.valid)) return
                        if (!field.value) return
                        onCount(field.valueAsNumber)
                    }} />
                </label>
                <TeacherReviewSectionPoints points={scoring.score.points} onChange={points => onScore({ ...scoring.score, points })} />
                {onRemove && (
                    <button className="exam-button exam-review-danger" type="button" aria-label={`Bỏ phần ${index + 1}`} onClick={onRemove}>
                        <Trash2 aria-hidden="true" />
                    </button>
                )}
            </div>
            {scoring.counts.length > 0 && <TeacherReviewTrueFalseScoring score={scoring.score} counts={scoring.counts} onChange={onScore} />}
            {count === 0 ? <p className="exam-review-note">Nhập số câu để tạo phiếu cho phần này.</p> : kind && (
                <details className="exam-review-pdf-answers" open>
                    <summary>Nhập đáp án</summary>
                    <div className="exam-review-pdf-answer-grid" key={kind}>
                        {questionNumbers.map((number, question) => (
                            <AnswerField key={question} name={`${id}:${question + 1}`}
                                label={`Câu ${number}${occurrences[question] ? ` (lần ${occurrences[question]})` : ''}`}
                                kind={kind} initialAnswers={answers[question]} slots={statementCounts?.[question] ?? (answers[question]?.length || 4)}
                                onSlots={next => onStatements(question, next)} />
                        ))}
                    </div>
                </details>
            )}
        </fieldset>
    )
}

function AnswerField({ name, label, kind, initialAnswers = [], slots, onSlots }: {
    name: string
    label: string
    kind: WorksheetQuestionKind
    initialAnswers?: string[]
    slots: number
    onSlots: (count: number) => void
}) {
    if (kind === 'true_false') return (
        <fieldset className="exam-review-pdf-true-false">
            <legend>{label}</legend>
            <label>
                Số ý
                <input type="number" name={`${name}:slots`} required min={1} max={statementLabels.length} step={1} defaultValue={slots} onChange={(event) => {
                    if (event.currentTarget.value && event.currentTarget.validity.valid) onSlots(event.currentTarget.valueAsNumber)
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
    if (kind === 'multiple_choice') return <AnswerSelect name={name} label={label} options={['A', 'B', 'C', 'D']} initialAnswer={initialAnswers[0]} />
    return <label>{label}<input type="text" name={name} placeholder="Đáp án" maxLength={50} defaultValue={initialAnswers[0]} /></label>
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

function worksheetQuestionNumber(index: number, numbers: number[] = []) {
    return numbers[index] ?? (numbers.at(-1) ?? 0) + index + 1 - numbers.length
}

export function readPdfWorksheetQuestions(data: FormData, id: number, count: number, numbers?: number[]): ReviewPaperQuestion[] {
    const kind = data.get(`${id}:kind`)
    if (kind !== 'multiple_choice' && kind !== 'true_false' && kind !== 'short_answer') {
        throw new Error('Chọn loại câu cho phần này.')
    }
    return Array.from({ length: count }, (_, index) => {
        const number = worksheetQuestionNumber(index, numbers)
        const name = `${id}:${index + 1}`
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
