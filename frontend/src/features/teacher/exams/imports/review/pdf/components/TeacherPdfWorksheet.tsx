import { summaryArrow } from '../../../../../../../components/selectArrowClasses'
import { Trash2 } from 'lucide-react'
import { useCallback } from 'react'
import { numberOccurrences } from '../../../../../../../lib/numberOccurrences'
import { TeacherReviewSectionPoints, TeacherReviewTrueFalseScoring } from '../../components/TeacherReviewSectionScoring'
import type { PaperAnswer, ReviewPaperQuestion, SavedReviewPaper } from '../../services/reviewPaperService'
import type { ReviewPartScore, ReviewPartScoring } from '../../reviewScoring'

const questionKinds = {
    multiple_choice: 'Trắc nghiệm',
    true_false: 'Đúng/Sai',
    short_answer: 'Trả lời ngắn',
}

export type WorksheetQuestionKind = keyof typeof questionKinds

// locked: đề đã phát hành, chỉ sửa đáp án; loại câu, số câu, số ý và điểm giữ nguyên.
export function TeacherPdfWorksheetPart({ id, index, kind, count, numbers, missing, answers = [], statementCounts, scoring, locked = false, onCount, onKind, onStatements, onAnswer, onScore, onRemove }: {
    id: number
    index: number
    kind?: WorksheetQuestionKind
    count: number
    numbers?: number[]
    missing?: number[]
    answers?: string[][]
    statementCounts?: Record<number, number>
    scoring: ReviewPartScoring
    locked?: boolean
    onCount: (count: number) => void
    onKind: (kind: WorksheetQuestionKind) => void
    onStatements: (question: number, count: number) => void
    onAnswer: (question: number, answers: string[]) => void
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
                    <select name={`${id}:kind`} value={kind ?? ''} disabled={locked} onChange={event => onKind(event.target.value as WorksheetQuestionKind)}>
                        <option value="" disabled>Chọn loại câu</option>
                        {Object.entries(questionKinds).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                    </select>
                </label>
                <label>
                    Số câu
                    <input type="number" name={`${id}:count`} min={1} max={200} step={1} inputMode="numeric" defaultValue={count || ''} disabled={locked} onChange={(event) => {
                        const field = event.currentTarget
                        if (field.validity.badInput || (field.value && !field.validity.valid)) return
                        if (!field.value) return
                        onCount(field.valueAsNumber)
                    }} />
                </label>
                <TeacherReviewSectionPoints points={scoring.score.points} onChange={locked ? undefined : points => onScore({ ...scoring.score, points })} />
                {onRemove && (
                    <button className="exam-button exam-review-danger" type="button" aria-label={`Bỏ phần ${index + 1}`} onClick={onRemove}>
                        <Trash2 aria-hidden="true" />
                    </button>
                )}
            </div>
            {missing && !locked && (
                <p className="exam-review-note">
                    Bộ đọc không thấy {missing.map(number => `Câu ${number}`).join(', ')} trên PDF. Phiếu đã thêm vào, cô đối chiếu với đề.
                </p>
            )}
            {scoring.trueFalse && <TeacherReviewTrueFalseScoring score={scoring.score} onChange={locked ? undefined : onScore} />}
            {count === 0 ? <p className="exam-review-note">Nhập số câu để tạo phiếu cho phần này.</p> : kind && (
                <details className="exam-review-pdf-answers" open>
                    <summary className={summaryArrow}>Nhập đáp án</summary>
                    <div className="exam-review-pdf-answer-grid" key={kind}>
                        {questionNumbers.map((number, question) => (
                            <AnswerField key={question} name={`${id}:${question + 1}`}
                                label={`Câu ${number}${occurrences[question] ? ` (lần ${occurrences[question]})` : ''}`}
                                kind={kind} locked={locked} answers={answers[question]} slots={statementCounts?.[question] ?? (answers[question]?.length || 4)}
                                onAnswer={values => onAnswer(question, values)}
                                onSlots={next => onStatements(question, next)} />
                        ))}
                    </div>
                </details>
            )}
        </fieldset>
    )
}

function AnswerField({ name, label, kind, locked, answers = [], slots, onSlots, onAnswer }: {
    name: string
    label: string
    kind: WorksheetQuestionKind
    locked: boolean
    answers?: string[]
    slots: number
    onSlots: (count: number) => void
    onAnswer: (answers: string[]) => void
}) {
    const setSlotsInput = useCallback((input: HTMLInputElement | null) => {
        if (input) input.value = String(slots)
    }, [slots])
    if (kind === 'true_false') return (
        <fieldset className="exam-review-pdf-true-false">
            <legend>{label}</legend>
            <label>
                Số ý
                <input ref={setSlotsInput} type="number" name={`${name}:slots`} required min={1} max={statementLabels.length} step={1} defaultValue={slots} disabled={locked} onChange={(event) => {
                    if (event.currentTarget.value && event.currentTarget.validity.valid) onSlots(event.currentTarget.valueAsNumber)
                }} />
            </label>
            <div className="exam-review-pdf-answer-grid">
                {Array.from({ length: slots }, (_, index) => (
                    <AnswerSelect key={index} name={`${name}:${statementLabels[index]}`}
                        label={`Ý ${statementLabels[index]}`} options={['Đúng', 'Sai']} answer={answers[index]}
                        onAnswer={value => onAnswer(Array.from({ length: slots }, (_, i) => i === index ? value : answers[i] ?? ''))} />
                ))}
            </div>
        </fieldset>
    )
    if (kind === 'multiple_choice') return <AnswerSelect name={name} label={label} options={['A', 'B', 'C', 'D']}
        answer={answers[0]} onAnswer={value => onAnswer([value])} />
    return <label>{label}<input type="text" name={name} placeholder="Đáp án" maxLength={50}
        value={answers[0] ?? ''} onChange={event => onAnswer([event.target.value])} /></label>
}

const statementLabels = ['a', 'b', 'c', 'd']

function AnswerSelect({ name, label, options, answer = '', onAnswer }: {
    name: string; label: string; options: string[]; answer?: string; onAnswer: (value: string) => void
}) {
    return (
        <label>
            {label}
            <select name={name} value={answer} onChange={event => onAnswer(event.target.value)}>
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

// Đáp án trên phiếu của đề đã phát hành, theo đúng mã câu đã lưu. Ô trả lời ngắn chỉ hiện đáp án đầu tiên; giữ nguyên
// thì giữ cả các đáp án được chấp nhận khác. Câu để trống trả null.
export function readPdfWorksheetAnswers(data: FormData, id: number, questions: SavedReviewPaper['sections'][number]['questions'],
    saved: SavedReviewPaper['answers']) {
    return Object.fromEntries(questions.map((question, index): [string, PaperAnswer | null] => {
        const name = `${id}:${index + 1}`
        if (question.type === 'true_false') {
            const labels = question.statements ?? statementLabels
            const values = labels.map(label => data.get(`${name}:${label}`))
            return [question.id, values.every(Boolean) ? Object.fromEntries(labels.map((label, i) => [label, values[i] === 'Đúng'])) : null]
        }
        const value = String(data.get(name) ?? '').trim()
        const previous = saved[question.id]
        if (Array.isArray(previous) && value === previous[0]) return [question.id, previous]
        return [question.id, value || null]
    }))
}
