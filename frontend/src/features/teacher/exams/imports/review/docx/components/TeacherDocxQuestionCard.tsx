import { Pencil, TriangleAlert } from 'lucide-react'
import { useId, useState, type ReactNode } from 'react'
import { questionEditText, splitQuestionEdit } from '../../../../../../../components/exams/ExamQuestionText'
import { MathFormula } from '../../../../../../../lib/math'
import { TeacherTrueFalseChoice } from '../../components/TeacherTrueFalseChoice'
import { questionKindLabel } from '../../components/TeacherReviewPartOptions'
import type { DocxReviewBlock, DocxReviewQuestion } from '../../../../../../../components/exams/examSourceService'
import { docxQuestionOptions, type DocxDraft, type DocxQuestionKind } from '../docxPaper'
import { ExamDocxBlocks } from '../../../../../../../components/exams/ExamDocxBlocks'

// contentLocked: đề đã phát hành, chỉ đổi đáp án; nội dung câu giữ như học sinh đang thấy.
export function TeacherDocxQuestionCard({ question, draft, contentLocked, onChange, sourceFileId, tags }: {
    /** Nhãn kiến thức, dạng bài, mức độ của câu. */
    tags?: ReactNode
    sourceFileId: number
    contentLocked: boolean
    question: DocxReviewQuestion
    draft: DocxDraft
    onChange: (draft: DocxDraft) => void
}) {
    const [editing, setEditing] = useState(false)
    const radioGroup = useId()
    const kind = draft.kind ?? question.kind
    const options = docxQuestionOptions(question, kind)
    const fields = [['stem', 'Nội dung câu', question.stem] as const, ...options.map(([option, blocks]) => [option, `Phương án ${option}`, blocks] as const)]
    // Ô sửa: công thức có LaTeX giữ dạng $LaTeX$, hình/bảng/công thức chỉ có ảnh thành mốc [[hình 1]]... để sửa chữ
    // không làm mất hay dời chỗ chúng. Bản sửa cũ đã được thêm mốc một lần khi mở đề (restoreDocxReview); ở đây không
    // thêm lại theo từng lần gõ để gõ dở vào mốc không nhảy con trỏ hay sinh mốc trùng.
    const textFor = (id: string, blocks: DocxReviewBlock[]) => draft.edits[id] ?? questionEditText(blocks)
    const contentFor = (id: string, blocks: DocxReviewBlock[]) => {
        const edit = draft.edits[id]
        if (edit === undefined) return <ExamDocxBlocks blocks={blocks} sourceFileId={sourceFileId} />
        const { parts, rest } = splitQuestionEdit(edit, blocks)
        return <>{parts.map((part, index) => {
            if (typeof part === 'string') return <span key={index} className="whitespace-pre-line">{part}</span>
            if ('latex' in part) return <MathFormula key={index} latex={part.latex} className="exam-docx-math" />
            return <ExamDocxBlocks key={index} blocks={[part.block]} sourceFileId={sourceFileId} />
        })}<ExamDocxBlocks blocks={rest} sourceFileId={sourceFileId} /></>
    }
    const setAnswer = (key: string, value: string) => onChange({ ...draft, answers: { ...draft.answers, [key]: value } })
    const suggestion = question.answer.status === 'suggested' ? question.answer.value : null
    const suggestionFilled = suggestion !== null && (typeof suggestion === 'string'
        ? (draft.answers.choice ?? draft.answers.short) === suggestion
        : Object.entries(suggestion).every(([label, value]) => draft.answers[label] === (value ? 'Đúng' : 'Sai')))

    return (
        <article className="exam-review-pdf-card">
            <header className="exam-review-pdf-card-head">
                <div className="exam-review-pdf-card-title">
                    <h3>Câu {question.number}</h3>
                    <span className="exam-review-badge">{questionKindLabel[kind]}</span>
                    {tags}
                    {question.flags.some((flag) => flag.code === 'formula_unverified') && (
                        <span className="exam-review-pdf-card-state">Cần đối chiếu</span>
                    )}
                </div>
                {!contentLocked && <button className="exam-button" type="button" aria-expanded={editing} onClick={() => setEditing(!editing)}><Pencil aria-hidden="true" /> {editing ? 'Xong' : 'Sửa'}</button>}
            </header>
            {question.kind === 'unknown' && (
                <label className="exam-review-pdf-extracted-label">
                    Loại câu
                    <select value={draft.kind ?? ''} onChange={(event) => onChange({
                        ...draft, kind: (event.target.value || undefined) as DocxQuestionKind | undefined,
                        answers: {},
                    })}>
                        <option value="">Chọn loại câu</option>
                        {docxQuestionOptions(question, 'multiple_choice').length >= 2 && <option value="multiple_choice">Trắc nghiệm</option>}
                        {docxQuestionOptions(question, 'true_false').length > 0 && <option value="true_false">Đúng/Sai</option>}
                        <option value="short_answer">Trả lời ngắn</option>
                    </select>
                </label>
            )}
            {editing ? (
                <div className="exam-review-pdf-question-edit">
                    <p className="exam-review-note">Mốc như [[hình 1]], [[công thức 2]], [[bảng 1]] giữ chỗ cho hình, công thức và bảng của tệp Word. Có thể dời mốc; xóa mốc thì hình, bảng hoặc công thức dạng ảnh hiện ở cuối câu, còn công thức đã có LaTeX thì bỏ.</p>
                    {fields.map(([id, label, blocks]) => (
                        <label className="exam-review-pdf-extracted-label" key={id}>
                            {label}
                            <textarea value={textFor(id, blocks)} onChange={(event) => onChange({
                                ...draft, edits: { ...draft.edits, [id]: event.target.value },
                            })} />
                        </label>
                    ))}
                </div>
            ) : <div className="exam-review-pdf-card-copy">{question.stem.length || draft.edits.stem ? contentFor('stem', question.stem) : 'Xem nội dung trích từ Word.'}</div>}
            {question.flags.map((flag) => <p key={flag.code} className={flag.severity === 'error'
                ? 'flex items-start gap-2 rounded-[.6rem] border border-[#f1c98b] bg-[#fff4e2] px-3 py-2 text-[#6f3d00]' : 'exam-review-note'}>
                {flag.severity === 'error' && <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />}{flag.message}
            </p>)}
            {suggestion !== null && (suggestionFilled ? <p className="exam-review-note">Đáp án điền sẵn từ tệp Word.</p> :
                <p className="exam-review-note">Gợi ý từ tệp: {typeof suggestion === 'string' ? suggestion
                    : Object.entries(suggestion).map(([key, value]) => `${key} ${value ? 'Đúng' : 'Sai'}`).join(' · ')}</p>
            )}
            {kind === 'multiple_choice' && (
                <fieldset className="exam-review-pdf-card-options">
                    <legend className="sr-only">Chọn đáp án</legend>
                    {options.map(([option, blocks]) => (
                        <label className="exam-review-pdf-card-choice" key={option}>
                            <input type="radio" name={radioGroup} checked={draft.answers.choice === option} onChange={() => setAnswer('choice', option)} />
                            <span>{option}. {contentFor(option, blocks)}</span>
                        </label>
                    ))}
                </fieldset>
            )}
            {kind === 'true_false' && (
                <div className="exam-review-pdf-card-statements">
                    {options.map(([option, blocks]) => (
                        <div key={option} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-[.55rem] bg-[#f3f7fd] p-[.6rem] max-[480px]:grid-cols-1">
                            <span>{option}. {contentFor(option, blocks)}</span>
                            <TeacherTrueFalseChoice label={option} value={draft.answers[option] ?? ''} onChange={value => setAnswer(option, value)} />
                        </div>
                    ))}
                </div>
            )}
            {kind === 'short_answer' && (
                <div className="exam-review-pdf-card-statements">
                    <label>Đáp án <input value={draft.answers.short ?? ''} onChange={(event) => setAnswer('short', event.target.value)} /></label>
                </div>
            )}
        </article>
    )
}
