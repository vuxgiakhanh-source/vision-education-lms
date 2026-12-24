import { partGroups, partLabel } from '../../components/TeacherReviewPartOptions'
import { TeacherReviewSectionPoints, TeacherReviewTrueFalseScoring } from '../../components/TeacherReviewSectionScoring'
import type { ReviewPartScore, ReviewPartScoring } from '../../reviewScoring'
import type { DocxReviewQuestion, DocxReviewResult } from '../../../../../../../components/exams/examSourceService'
import { docxQuestionOptions, emptyDraft, type DocxDraft } from '../docxPaper'

type DocxPart = DocxReviewResult['sections'][number]

/**
 * Phiếu đáp án của đề Word: điền nhanh mọi câu của một đề trên một màn, không mở từng câu.
 * Ghi vào cùng bản nháp với chế độ từng câu (khóa `phần:câu`), nên chuyển qua lại không mất đáp án.
 * Câu chưa rõ loại hoặc có cảnh báo của bộ đọc có nút mở câu để cô đối chiếu.
 */
export function TeacherDocxAnswerSheet({ parts, exam, drafts, scoreOf, locked, isAutoFilled, onDraft, onScore, onOpenQuestion }: {
    parts: DocxPart[]
    exam: number
    drafts: Record<string, DocxDraft>
    scoreOf: (index: number) => ReviewPartScoring
    locked: boolean
    isAutoFilled: (key: string) => boolean
    onDraft: (key: string, draft: DocxDraft) => void
    onScore: (index: number, score: ReviewPartScore) => void
    onOpenQuestion: (part: number, question: number) => void
}) {
    // Tệp một đề: một nhóm phẳng (exam = null) coi là đề 1. position để phần không có tiêu đề vẫn có tên "Phần n".
    const items = partGroups(parts).find(group => (group.exam ?? 1) === exam)?.items ?? []

    return (
        <div className="exam-review-pdf-worksheet">
            {items.map(({ item, index, position }) => {
                const scoring = scoreOf(index)
                return (
                    <fieldset key={index} className="exam-review-pdf-part">
                        <legend title={item.title}>{partLabel(item, position)}</legend>
                        <div className="exam-docx-sheet-fields">
                            <TeacherReviewSectionPoints points={scoring.score.points}
                                onChange={locked ? undefined : points => onScore(index, { ...scoring.score, points })} />
                        </div>
                        {item.flags?.map(flag => <p key={flag.code} className="exam-review-note">{flag.message}</p>)}
                        {scoring.trueFalse && <TeacherReviewTrueFalseScoring score={scoring.score}
                            onChange={locked ? undefined : score => onScore(index, score)} />}
                        <div className="exam-review-pdf-answer-grid">
                            {item.questions.map((question, questionIndex) => {
                                const key = `${index}:${questionIndex}`
                                return (
                                    <SheetQuestion key={key} name={`docx-sheet-${key}`} question={question}
                                        draft={drafts[key] ?? emptyDraft} autoFilled={isAutoFilled(key)}
                                        onDraft={draft => onDraft(key, draft)}
                                        onOpen={() => onOpenQuestion(index, questionIndex)} />
                                )
                            })}
                        </div>
                    </fieldset>
                )
            })}
        </div>
    )
}

function SheetQuestion({ name, question, draft, autoFilled, onDraft, onOpen }: {
    name: string
    question: DocxReviewQuestion
    draft: DocxDraft
    autoFilled: boolean
    onDraft: (draft: DocxDraft) => void
    onOpen: () => void
}) {
    const kind = draft.kind ?? question.kind
    // Nhãn Tự điền nằm cùng dòng với "Câu n" (một phần tử) để ô có nhãn và ô không nhãn cao bằng nhau, ô chọn thẳng hàng.
    const label = <span className="exam-docx-sheet-name">Câu {question.number}{autoFilled && <span className="exam-docx-sheet-auto" title="Lấy từ dấu đánh dấu hoặc lời giải trong tệp Word">Tự điền</span>}</span>
    const setAnswer = (key: string, value: string) => onDraft({ ...draft, answers: { ...draft.answers, [key]: value } })
    // Cảnh báo của bộ đọc (công thức chưa chắc, đổi loại câu…) vẫn hiện trên phiếu để cô không điền mà bỏ qua chúng.
    const check = question.flags.length > 0 && (
        <button className="exam-docx-sheet-check" type="button" title={question.flags.map(flag => flag.message).join('\n')} onClick={onOpen}>
            Cần đối chiếu
        </button>
    )

    if (kind === 'unknown') return (
        <div className="exam-docx-sheet-cell">
            <span className="exam-docx-sheet-label">{label}</span>
            <button className="exam-docx-sheet-check" type="button" onClick={onOpen}>Chọn loại câu</button>
        </div>
    )

    const options = docxQuestionOptions(question, kind)
    if (kind === 'true_false') return (
        <fieldset className="exam-review-pdf-true-false">
            <legend>{label}{check}</legend>
            <div className="exam-review-pdf-answer-grid">
                {options.map(([option]) => (
                    <label key={option}>
                        Ý {option}
                        <select name={`${name}:${option}`} value={draft.answers[option] ?? ''} onChange={event => setAnswer(option, event.target.value)}>
                            <option value="">Chọn</option>
                            <option>Đúng</option>
                            <option>Sai</option>
                        </select>
                    </label>
                ))}
            </div>
        </fieldset>
    )

    return (
        <div className="exam-docx-sheet-cell">
            {kind === 'multiple_choice' ? (
                <label>
                    {label}
                    <select name={name} value={draft.answers.choice ?? ''} onChange={event => setAnswer('choice', event.target.value)}>
                        <option value="">Chọn</option>
                        {options.map(([option]) => <option key={option}>{option}</option>)}
                    </select>
                </label>
            ) : (
                <label>
                    {label}
                    <input type="text" name={name} placeholder="Đáp án" value={draft.answers.short ?? ''}
                        onChange={event => setAnswer('short', event.target.value)} />
                </label>
            )}
            {check}
        </div>
    )
}
