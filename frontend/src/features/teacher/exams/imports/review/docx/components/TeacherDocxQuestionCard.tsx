import { Pencil } from 'lucide-react'
import { useId, useState } from 'react'
import { questionEditText, splitQuestionEdit } from '../../../../../../../components/exams/ExamQuestionText'
import { MathFormula } from '../../../../../../../lib/math'
import { questionKindLabel } from '../../components/TeacherReviewPartOptions'
import type { DocxReviewBlock, DocxReviewQuestion } from '../../../../../../../components/exams/examSourceService'
import { docxQuestionOptions, type DocxDraft, type DocxQuestionKind } from '../docxPaper'
import { ExamDocxBlocks } from '../../../../../../../components/exams/ExamDocxBlocks'

// contentLocked: đề đã phát hành, chỉ đổi đáp án; nội dung câu giữ như học sinh đang thấy.
export function TeacherDocxQuestionCard({ question, draft, contentLocked, onChange, sourceFileId }: {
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
            if (typeof part === 'string') return part
            if ('latex' in part) return <MathFormula key={index} latex={part.latex} className="exam-docx-math" />
            return <ExamDocxBlocks key={index} blocks={[part.block]} sourceFileId={sourceFileId} />
        })}<ExamDocxBlocks blocks={rest} sourceFileId={sourceFileId} /></>
    }
    const setAnswer = (key: string, value: string) => onChange({ ...draft, answers: { ...draft.answers, [key]: value } })
    const suggestion = question.answer.status === 'suggested' ? question.answer.value : null

    return (
        <article className="exam-review-pdf-card">
            <header className="exam-review-pdf-card-head">
                <div className="exam-review-pdf-card-title">
                    <h3>Câu {question.number}</h3>
                    <span className="exam-review-badge">{questionKindLabel[kind]}</span>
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
            {question.flags.map((flag) => <p className="exam-review-note" key={flag.code}>{flag.message}</p>)}
            {suggestion !== null && (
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
                        <label key={option}>
                            <span>{option}. {contentFor(option, blocks)}</span>
                            <select value={draft.answers[option] ?? ''} onChange={(event) => setAnswer(option, event.target.value)}>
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
                    <label>Đáp án <input value={draft.answers.short ?? ''} onChange={(event) => setAnswer('short', event.target.value)} /></label>
                </div>
            )}
        </article>
    )
}
