import { Pencil } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { TeacherPdfQuestionImage, type usePdfDocument } from './TeacherPdfPages'
import type { PdfReviewQuestion } from '../sourceFileService'

export const pdfQuestionKindLabel = {
    multiple_choice: 'Trắc nghiệm',
    true_false: 'Đúng/Sai',
    short_answer: 'Trả lời ngắn',
    unknown: 'Chưa rõ loại',
}

export type PdfQuestionDraft = { text: string; checked: boolean; answers: string[] }

export function TeacherPdfQuestionCard({ document, question, draft, nextTop, onChange, onPage }: {
    document: ReturnType<typeof usePdfDocument>
    question: PdfReviewQuestion
    draft: PdfQuestionDraft
    nextTop?: number
    onChange: (draft: PdfQuestionDraft) => void
    onPage: () => void
}) {
    const [editing, setEditing] = useState(false)
    const radioGroup = useId()
    const editor = useRef<HTMLTextAreaElement>(null)
    const { number, kind, page, top } = question
    const slotCount = draft.answers.length || 4

    return (
        <article className="exam-review-pdf-card">
            <header className="exam-review-pdf-card-head">
                <div className="exam-review-pdf-card-title">
                    <h3>Câu {number}</h3>
                    <span className="exam-review-badge">{pdfQuestionKindLabel[kind]}</span>
                    <label className="exam-review-pdf-card-state" data-confirmed={draft.checked || undefined}>
                        <input type="checkbox" aria-label="Đã đối chiếu với trang gốc" checked={draft.checked}
                            onChange={(event) => onChange({ ...draft, checked: event.target.checked })} />
                        {draft.checked ? 'Đã đối chiếu' : 'Cần đối chiếu'}
                    </label>
                </div>
                <div className="exam-review-pdf-card-actions">
                    <button className="exam-button" type="button" aria-expanded={editing} onClick={() => {
                        setEditing(!editing)
                        if (!editing) requestAnimationFrame(() => editor.current?.focus())
                    }}>
                        <Pencil aria-hidden="true" /> {editing ? 'Xong' : 'Sửa'}
                    </button>
                    <button className="exam-button" type="button" onClick={onPage}>Trang {page}</button>
                </div>
            </header>
            {editing && (
                <div className="exam-review-pdf-question-edit">
                    <label className="exam-review-pdf-extracted-label">
                        Nội dung trích từ PDF
                        <textarea ref={editor} value={draft.text} onChange={(event) => onChange({ ...draft, text: event.target.value, checked: false })} />
                    </label>
                    {question.flags.map((flag) => <p className="exam-review-note" key={flag.code}>{flag.message}</p>)}
                </div>
            )}
            {!editing && (
                draft.checked
                    ? <p className="exam-review-pdf-card-copy">{draft.text || 'Chưa có nội dung.'}</p>
                    : <TeacherPdfQuestionImage pdf={document.pdf} pageNumber={page} top={top} nextTop={nextTop} questionNumber={number} />
            )}
            {kind === 'multiple_choice' && (
                <fieldset className="exam-review-pdf-card-options">
                    <legend className="sr-only">Đáp án câu {number}</legend>
                    {['A', 'B', 'C', 'D'].map((option) => (
                        <label className="exam-review-pdf-card-choice" key={option}>
                            <input type="radio" name={radioGroup} checked={draft.answers[0] === option} onChange={() => onChange({ ...draft, answers: [option] })} />
                            {option}.
                        </label>
                    ))}
                </fieldset>
            )}
            {kind === 'multiple_choice' && draft.answers[0] && (
                <p className="exam-review-pdf-card-answer">Đáp án đúng: {draft.answers[0]}</p>
            )}
            {kind === 'true_false' && (
                <div className="exam-review-pdf-card-statements">
                    <label>Số ý <input type="number" min={1} max={26} step={1} defaultValue={slotCount} onChange={(event) => {
                        const field = event.currentTarget
                        if (field.value && field.validity.valid) onChange({ ...draft, answers: Array.from({ length: field.valueAsNumber }, (_, i) => draft.answers[i] ?? '') })
                    }} /></label>
                    {Array.from({ length: slotCount }, (_, index) => (
                        <label key={index}>Ý {String.fromCharCode(97 + index)}
                            <select value={draft.answers[index] ?? ''} onChange={(event) => {
                                const answer = event.target.value
                                onChange({ ...draft, answers: Array.from({ length: slotCount }, (_, i) => i === index ? answer : draft.answers[i] ?? '') })
                            }}>
                                <option value="">Chọn</option>
                                <option>Đúng</option>
                                <option>Sai</option>
                            </select>
                        </label>
                    ))}
                </div>
            )}
            {kind === 'short_answer' && (
                <div className="exam-review-pdf-card-statements">
                    <label>Đáp án <input type="text" value={draft.answers[0] ?? ''} onChange={(event) => onChange({ ...draft, answers: [event.target.value] })} /></label>
                </div>
            )}
        </article>
    )
}
