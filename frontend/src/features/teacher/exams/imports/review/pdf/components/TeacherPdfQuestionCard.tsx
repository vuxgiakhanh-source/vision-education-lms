import { TeacherTrueFalseChoice } from '../../components/TeacherTrueFalseChoice'
import { Pencil } from 'lucide-react'
import { useId, useRef, useState, type ReactNode } from 'react'
import { questionKindLabel } from '../../components/TeacherReviewPartOptions'
import { TeacherPdfQuestionImage, type PdfQuestionPosition, type usePdfDocument } from '../../components/TeacherPdfPages'
import type { PdfReviewQuestion } from '../../../../../../../components/exams/examSourceService'

export type PdfQuestionDraft = { text: string; checked: boolean; answers: string[] }

export function TeacherPdfQuestionCard({ document, question, draft, next, onChange, onPage, tags }: {
    tags?: ReactNode
    document: ReturnType<typeof usePdfDocument>
    question: PdfReviewQuestion
    draft: PdfQuestionDraft
    next?: PdfQuestionPosition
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
                    <span className="exam-review-badge">{questionKindLabel[kind]}</span>
                    {tags}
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
                    : <TeacherPdfQuestionImage pdf={document.pdf} pageNumber={page} top={top} next={next} questionNumber={number} />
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
                    <label>Số ý <input type="number" min={1} max={4} step={1} defaultValue={slotCount} onChange={(event) => {
                        const field = event.currentTarget
                        if (field.value && field.validity.valid) onChange({ ...draft, answers: Array.from({ length: field.valueAsNumber }, (_, i) => draft.answers[i] ?? '') })
                    }} /></label>
                    {Array.from({ length: slotCount }, (_, index) => (
                        <div key={index} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-[.55rem] bg-[#f3f7fd] p-[.6rem] max-[480px]:grid-cols-1">
                            <span>Ý {String.fromCharCode(97 + index)}</span>
                            <TeacherTrueFalseChoice label={String.fromCharCode(97 + index)} value={draft.answers[index] ?? ''} onChange={answer =>
                                onChange({ ...draft, answers: Array.from({ length: slotCount }, (_, i) => i === index ? answer : draft.answers[i] ?? '') })} />
                        </div>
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
