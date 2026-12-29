import type { ReactNode } from 'react'
import { TeacherReviewPartOptions } from '../../components/TeacherReviewPartOptions'
import type { ReviewPartScore, ReviewPartScoring } from '../../reviewScoring'
import type { usePdfDocument } from '../../components/TeacherPdfPages'
import { ExamQuestionStrip } from '../../../../../../../components/exams/ExamQuestionStrip'
import { TeacherReviewSectionPoints, TeacherReviewTrueFalseScoring } from '../../components/TeacherReviewSectionScoring'
import { nextQuestionPosition } from '../pdfWorksheetParts'
import { TeacherPdfQuestionCard, type PdfQuestionDraft } from './TeacherPdfQuestionCard'
import type { PdfQuestionReview, ReviewablePdfKind } from '../usePdfQuestionReview'

/** Nội dung tab "Duyệt câu": chọn phần, điểm phần, loại câu và thẻ từng câu cắt từ PDF. */
export function TeacherPdfQuestionReview({ review, document, partScore, worksheetAnswers, onDraftChange, onKindChange, onPartScore, onOpenWorksheet, tags }: {
    tags?: ReactNode
    review: PdfQuestionReview
    document: ReturnType<typeof usePdfDocument>
    /** Điểm của phần đang xem trên phiếu; không có khi phần thuộc đề khác với đề đang khai phiếu. */
    partScore?: ReviewPartScoring
    worksheetAnswers?: string[]
    onDraftChange: (draft: PdfQuestionDraft) => void
    onKindChange: (kind: ReviewablePdfKind) => void
    onPartScore: (score: ReviewPartScore) => void
    onOpenWorksheet: () => void
}) {
    const { question, section, sectionIndex, result, scanFlag, drafts, draftKey } = review
    if (!question) {
        return (
            <div className="exam-review-pdf-suggestions">
                <p className="exam-review-note" role="status">
                    {result === null ? 'Đang đọc câu hỏi trong PDF…'
                        : result === 'failed' ? 'Chưa đọc được câu hỏi từ PDF.'
                        : scanFlag ? scanFlag.message
                        : 'Chưa tìm được số câu từ PDF.'}
                </p>
                {result !== null && <button className="exam-button" type="button" onClick={onOpenWorksheet}>Khai phiếu thủ công</button>}
                {result === 'failed' && <button className="exam-button" type="button" onClick={review.retry}>Thử đọc lại</button>}
            </div>
        )
    }
    const draft = drafts[draftKey] ?? { text: question.stem.map((block) => block.text).join(' '), answers: [], checked: false }
    return (
        <div className="exam-review-pdf-suggestions">
            {scanFlag && <p className="exam-review-note" role="alert">{scanFlag.message}</p>}
            <div className="exam-review-pdf-selectors exam-review-scored-selectors">
                <label>
                    Phần
                    <select value={sectionIndex} onChange={event => review.selectSection(Number(event.target.value))}>
                        <TeacherReviewPartOptions parts={review.sections} kindOf={review.sectionKind} />
                    </select>
                </label>
                {partScore && <TeacherReviewSectionPoints points={partScore.score.points}
                    onChange={points => onPartScore({ ...partScore.score, points })} />}
            </div>
            {!partScore && <p className="exam-review-note">Chỉnh điểm của phần này trong Phiếu trả lời.</p>}
            {section.kind === 'unknown' && (
                <div className="exam-review-pdf-selectors">
                    <label>
                        Loại câu của phần này
                        <select value={review.kindOverride ?? ''} onChange={(event) => onKindChange(event.target.value as ReviewablePdfKind)}>
                            <option value="" disabled>Chọn loại câu để hiện ô đáp án</option>
                            <option value="multiple_choice">Trắc nghiệm</option>
                            <option value="true_false">Đúng/Sai</option>
                            <option value="short_answer">Trả lời ngắn</option>
                        </select>
                    </label>
                </div>
            )}
            {partScore?.trueFalse && <TeacherReviewTrueFalseScoring score={partScore.score} onChange={onPartScore} />}
            <ExamQuestionStrip
                questions={section.questions.map((item, index) => {
                    const draft = drafts[`${sectionIndex}:${index}`]
                    const reviewed = Boolean(draft && (draft.checked ||
                        (draft.answers.length > 0 && draft.answers.every((answer) => answer.trim()))))
                    return { number: item.number, reviewed }
                })}
                currentIndex={review.questionIndex}
                onSelect={review.selectQuestion}
            />
            <TeacherPdfQuestionCard
                key={`${draftKey}:${question.kind}`}
                document={document}
                question={question}
                tags={tags}
                draft={worksheetAnswers ? { ...draft, answers: worksheetAnswers } : draft}
                next={nextQuestionPosition(review.foundSections, question)}
                onPage={() => review.setJump({ page: question.page })}
                onChange={onDraftChange}
            />
        </div>
    )
}
