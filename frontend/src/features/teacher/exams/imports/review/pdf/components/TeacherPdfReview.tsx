'use client'

import { confirmDialog } from '../../../../../../../components/confirmDialog'
import { Check, ChevronRight, Plus } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { getPaperScoring, type PaperScoring } from '../../../../scoring/services/paperScoringService'
import { usePdfDocument } from '../../components/TeacherPdfPages'
import type { ExamAnswers } from '../../services/reviewPaperService'
import { TeacherAnswerConfirmation } from '../../components/TeacherAnswerConfirmation'
import { getSavedReviewPaper, type AttachedExamPaper } from '../../services/reviewPaperService'
import { useReviewSave } from '../../useReviewSave'
import { buildReviewScoring, restoreReviewPartScore, reviewPartScore, reviewTotalPoints, type ReviewPartScore } from '../../reviewScoring'
import {
    canRestoreWorksheet, canUseSuggestions, emptyWorksheet, pdfPartScore, pdfPartScoreKey, readWorksheetSections,
    restoreWorksheetParts, withMissingQuestions, type WorksheetPart,
} from '../pdfWorksheetParts'
import type { PdfQuestionDraft } from './TeacherPdfQuestionCard'
import { useTeacherFolders } from '../../../../../materials/components/TeacherFolders'
import { TeacherReviewQuestionTags } from '../../components/TeacherReviewQuestionTags'
import type { QuestionClassification } from '../../services/reviewPaperService'
import { TeacherPdfQuestionReview } from './TeacherPdfQuestionReview'
import { TeacherPdfSourcePane } from './TeacherPdfSourcePane'
import { readPdfWorksheetAnswers, TeacherPdfWorksheetPart } from './TeacherPdfWorksheet'
import { usePdfQuestionReview, type ReviewablePdfKind } from '../usePdfQuestionReview'

/**
 * Duyệt đề PDF. Tab "Duyệt câu" xem từng câu bộ đọc tìm được; tab "Phiếu trả lời" khai số câu, loại câu, đáp án và
 * điểm từng phần rồi lưu thành đề. Khi không có `onUsePaper` (đề đã phát hành) chỉ cho sửa đáp án và chấm lại.
 */
export function TeacherPdfReview({ practice = false, bankOnly = false, pdfUrl, filename, sourceFileId, examAnswers, savedPaperId, open, onBack, onUsePaper }: {
    pdfUrl: string
    bankOnly?: boolean
    practice?: boolean
    filename: string
    sourceFileId: number
    examAnswers?: ExamAnswers
    savedPaperId: number | null
    open: boolean
    onBack: () => void
    onUsePaper?: (paper: AttachedExamPaper, otherEdits: boolean) => void
}) {
    const published = !onUsePaper
    const nextPartId = useRef(1)
    const initialPaperId = useRef(savedPaperId)
    const savedWorksheet = useRef<AttachedExamPaper | null>(null)
    // Đề đã phát hành đang sửa đáp án: mã câu và phiên bản để gửi đúng đề.
    const {
        confirmation, publishedPaper, saveInProgress, errorMessage, saving, saveError, setSaveError, savedMessage,
        setSavedMessage, showSaveError, savePublishedAnswers, saveDraft,
    } = useReviewSave(bankOnly, examAnswers?.exam_id)
    const worksheetChanged = useRef(false)
    const worksheet = useRef<HTMLFormElement>(null)
    const reviewBody = useRef<HTMLDivElement>(null)
    const [restoring, setRestoring] = useState(savedPaperId !== null)
    const [mode, setMode] = useState<'review' | 'worksheet'>(published ? 'worksheet' : 'review')
    const [worksheetParts, setWorksheetParts] = useState<WorksheetPart[] | null>(null)
    const [partScores, setPartScores] = useState<Record<string, ReviewPartScore>>({})
    const pdf = usePdfDocument(pdfUrl)
    const folders = useTeacherFolders('questions', 0, open && !practice && !published)
    const [tags, setTags] = useState<Record<string, QuestionClassification | undefined>>({})
    const review = usePdfQuestionReview(sourceFileId, published)
    const { sections, sectionIndex, currentExam, detectedExams } = review

    const suggestedParts = review.partsFromExam(currentExam)
    const canApply = canUseSuggestions(suggestedParts)
    const parts = worksheetParts ?? (canApply ? suggestedParts : emptyWorksheet)
    const scoredParts = parts.map(part => ({ part, scoring: pdfPartScore(part, partScores[pdfPartScoreKey(part)]) }))
    const questionCount = parts.reduce((total, part) => total + part.count, 0)
    const firstSource = parts.find(part => part.source)?.source
    const worksheetSection = firstSource && sections.find(item => item.questions[0].page === firstSource.page && item.questions[0].top === firstSource.top)
    const worksheetExam = worksheetSection ? worksheetSection.exam ?? 1 : currentExam
    const worksheetSuggestions = worksheetExam === currentExam ? suggestedParts : review.partsFromExam(worksheetExam)
    // Điểm phần ở tab duyệt câu sửa đúng phần trên phiếu; phần của đề khác với đề đang khai phiếu thì không cho sửa ở đây.
    const suggestedPart = suggestedParts.find(part => part.id === -sectionIndex - 1)
    // Phiếu cũ chưa lưu vị trí nguồn. Chỉ ghép khi một đề có cấu trúc khớp và phân biệt được từng phần.
    const matchesLegacyWorksheet = detectedExams.length === 1 && parts.length === suggestedParts.length
        && parts.every((part, index) => !part.source && part.kind === suggestedParts[index].kind && part.count === suggestedParts[index].count)
        && new Set(parts.map(part => `${part.kind}:${part.count}`)).size === parts.length
    const activeScoredPart = suggestedPart && worksheetExam === currentExam
        ? scoredParts.find(({ part }) => pdfPartScoreKey(part) === pdfPartScoreKey(suggestedPart))
            ?? (matchesLegacyWorksheet ? scoredParts[suggestedParts.indexOf(suggestedPart)] : undefined)
        : undefined
    const worksheetQuestion = activeScoredPart && review.section
        ? withMissingQuestions(review.section.questions.map(question => question.number)).sources.indexOf(review.questionIndex)
        : -1
    const reviewedPart = activeScoredPart?.part
    const linkedPart = reviewedPart && worksheetQuestion >= 0 && worksheetQuestion < reviewedPart.count
        && reviewedPart.numbers?.[worksheetQuestion] === review.question?.number ? reviewedPart : undefined
    const cardQuestion = linkedPart?.kind && review.question ? { ...review.question, kind: linkedPart.kind } : review.question
    const worksheetAnswers = linkedPart && worksheetParts
        ? linkedPart.answers?.[worksheetQuestion] ?? [] : undefined
    const totalPoints = reviewTotalPoints(scoredParts.map(({ scoring }) => scoring))
    const tagKey = reviewedPart?.source && cardQuestion
        ? `${reviewedPart.source.page}:${reviewedPart.source.top}:${cardQuestion.number}`
        : undefined
    const preparingWorksheet = restoring || (!published && review.result === null && worksheetParts === null)

    useEffect(() => {
        if (initialPaperId.current === null) return
        const controller = new AbortController()
        void getSavedReviewPaper(initialPaperId.current, sourceFileId, controller.signal, examAnswers).then(async paper => {
            if (controller.signal.aborted) return
            if (!paper) {
                if (published) setSaveError('Không tìm thấy phiếu trả lời đã chốt cho tệp PDF này.')
                return
            }
            if (!canRestoreWorksheet(paper)) {
                setSaveError('Không thể khôi phục phiếu có nhiều loại câu trong cùng một phần.')
                return
            }
            const response = examAnswers
                ? (examAnswers.exam_scale ? { custom: true as const, scoring: examAnswers.exam_scale } : { custom: false as const })
                : await getPaperScoring(paper.paper_id, controller.signal)
            if (controller.signal.aborted) return
            if (published) publishedPaper.current = paper
            const restored = restoreWorksheetParts(paper)
            const restoredTags: typeof tags = {}
            restored.forEach((part, index) => {
                const source = part.source
                if (!source) return
                paper.sections[index].questions.forEach(question => {
                    restoredTags[`${source.page}:${source.top}:${question.number}`] = paper.question_classification?.[question.id]
                })
            })
            setTags(restoredTags)
            if (response.custom) {
                setPartScores(Object.fromEntries(restored.map((part, index) =>
                    [pdfPartScoreKey(part), restoreReviewPartScore(response.scoring.sections[index])])))
                // Đề lưu theo thang cũ không dùng lại được: bấm "Dùng đề này" sẽ tạo đề mới với thang theo quy tắc hiện tại.
                savedWorksheet.current = { id: paper.paper_id, title: paper.title, sourceFileId, missing: paper.missing.length }
            }
            setWorksheetParts(restored)
            nextPartId.current = paper.sections.length + 1
            setMode('worksheet')
        }).catch(() => {
            if (!controller.signal.aborted) setSaveError('Chưa tải được phiếu đã lưu. Hãy làm mới trang rồi thử lại.')
        }).finally(() => {
            if (!controller.signal.aborted) setRestoring(false)
        })
        return () => controller.abort()
    }, [published, sourceFileId, publishedPaper, setSaveError, examAnswers])

    function openWorksheet() {
        setMode('worksheet')
        requestAnimationFrame(() => worksheet.current?.querySelector('input')?.focus())
    }

    async function applySuggestions() {
        if (!canUseSuggestions(worksheetSuggestions)) return
        if (worksheetParts && questionCount > 0 && !await confirmDialog('Thay các phần và đáp án trong phiếu bằng gợi ý từ PDF?')) return
        worksheetChanged.current = true
        setWorksheetParts(worksheetSuggestions.map(part => ({ ...part, id: nextPartId.current++ })))
        openWorksheet()
    }

    async function chooseWorksheetExam(exam: number) {
        if (exam === worksheetExam) return
        const index = sections.findIndex(item => (item.exam ?? 1) === exam)
        if (index < 0 || (worksheetParts && worksheetChanged.current
            && !await confirmDialog('Đổi đề sẽ thay phiếu trả lời đang chỉnh. Tiếp tục?'))) return
        worksheetChanged.current = true
        review.selectSection(index)
        setWorksheetParts(null)
    }

    function editPartScore(part: WorksheetPart, score: ReviewPartScore) {
        worksheetChanged.current = true
        setSaveError('')
        setPartScores(previous => ({ ...previous, [pdfPartScoreKey(part)]: score }))
    }

    function updateWorksheetPart(id: number, change: (part: WorksheetPart) => WorksheetPart) {
        setWorksheetParts(previous => (previous ?? parts).map(part => part.id === id ? change(part) : part))
    }

    function changeWorksheetAnswer(part: WorksheetPart, question: number, values: string[], fromCard = false) {
        worksheetChanged.current = true
        updateWorksheetPart(part.id, current => {
            const answers = Array.from({ length: current.count }, (_, index) => index === question ? values : current.answers?.[index] ?? [])
            const statementCounts = fromCard && current.kind === 'true_false'
                ? { ...current.statementCounts, [question]: values.length || 4 } : current.statementCounts
            return { ...current, answers, statementCounts }
        })
    }

    function changeQuestionDraft(draft: PdfQuestionDraft) {
        const before = worksheetAnswers ?? review.drafts[review.draftKey]?.answers ?? []
        review.setDraft(draft)
        if (draft.answers.length === before.length && draft.answers.every((value, index) => value === before[index])) return
        worksheetChanged.current = true
        if (worksheetParts && linkedPart) changeWorksheetAnswer(linkedPart, worksheetQuestion, draft.answers, true)
    }

    async function changeQuestionKind(kind: ReviewablePdfKind) {
        if (!await review.changeSectionKind(kind, reviewedPart?.answers?.some(answers => answers.some(Boolean)))) return
        worksheetChanged.current = true
        if (worksheetParts && reviewedPart) {
            updateWorksheetPart(reviewedPart.id, part => ({ ...part, kind, answers: undefined, statementCounts: undefined }))
        }
    }

    // Bỏ phần hoặc đổi loại câu làm mất đáp án của phần, nên hỏi trước khi phần đã có đáp án.
    async function confirmLosingAnswers(part: WorksheetPart, question: string) {
        return !part.answers?.some(answers => answers.some(answer => answer.trim())) || confirmDialog(question)
    }

    async function changePartKind(part: WorksheetPart, kind: ReviewablePdfKind) {
        if (!await confirmLosingAnswers(part, 'Đổi loại câu sẽ xóa đáp án đã nhập ở phần này. Tiếp tục?')) return
        worksheetChanged.current = true
        updateWorksheetPart(part.id, current => ({ ...current, kind, answers: undefined, statementCounts: undefined }))
    }

    async function removePart(part: WorksheetPart, index: number) {
        if (!await confirmLosingAnswers(part, `Bỏ phần ${index + 1} sẽ xóa đáp án đã nhập ở phần này. Tiếp tục?`)) return
        worksheetChanged.current = true
        setWorksheetParts(previous => (previous ?? parts).filter(item => item.id !== part.id))
    }

    function addPart() {
        worksheetChanged.current = true
        const id = nextPartId.current++
        setWorksheetParts(previous => [...(previous ?? parts), { id, count: 0, kind: 'multiple_choice' }])
        requestAnimationFrame(() => worksheet.current?.lastElementChild?.querySelector('select')?.focus())
    }

    async function usePaper(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (published) {
            const data = new FormData(event.currentTarget)
            await savePublishedAnswers(paper => Object.assign({}, ...paper.sections.map((section, index) =>
                readPdfWorksheetAnswers(data, index + 1, section.questions, paper.answers))))
            return
        }
        if (!onUsePaper || mode !== 'worksheet' || saveInProgress.current || preparingWorksheet) return
        if (!worksheetChanged.current && savedWorksheet.current) {
            onUsePaper(savedWorksheet.current, false)
            return
        }
        const title = filename.replace(/\.pdf$/i, '').trim().slice(0, 255) || 'Đề PDF'
        let paper: Parameters<typeof saveDraft>[1]
        let scoring: PaperScoring
        try {
            const sections = readWorksheetSections(new FormData(event.currentTarget), parts)
            const question_classification: Record<string, QuestionClassification> = {}
            sections.forEach((section, index) => {
                const source = parts[index].source
                if (!source) return
                section.questions.forEach((question, qIndex) => {
                    const value = tags[`${source.page}:${source.top}:${question.number}`]
                    if (value) question_classification[`${index + 1}.${qIndex + 1}`] = value
                })
            })
            paper = { title, source_file_id: sourceFileId, sections, question_classification }
            // Luôn gửi thang theo quy tắc mới, kể cả khi cô chưa sửa điểm hay công tắc (dùng điểm phần gợi ý).
            scoring = buildReviewScoring(sections.map(({ questions }, index) => reviewPartScore(
                questions.map(question => ({ type: question.type, statementCount: question.statements?.length })),
                partScores[pdfPartScoreKey(parts[index])],
            )))
        } catch (error) {
            if (!(error instanceof Error)) throw error
            showSaveError(error.message)
            return
        }
        await saveDraft(1, paper, scoring, saved => {
            const stored = Object.fromEntries(scoring.sections.map((item, index) =>
                [pdfPartScoreKey(parts[index]), restoreReviewPartScore(item)]))
            setPartScores(previous => ({ ...previous, ...stored }))
            const attached = { id: saved.paper_id, title, sourceFileId, missing: saved.missing.length }
            savedWorksheet.current = attached
            setWorksheetParts(parts)
            worksheetChanged.current = false
            onUsePaper(attached, false)
        })
    }

    return (
        <section id="exam-review" aria-labelledby="exam-review-title" data-pdf="">
            <h1 id="exam-review-title" className="sr-only">Duyệt đề</h1>
            <div className="exam-review-grid">
                <TeacherPdfSourcePane pdfUrl={pdfUrl} document={pdf} jump={review.jump} open={open}
                    backLabel={published ? 'Quay lại Cài đặt kỳ thi' : (practice || bankOnly) ? 'Quay lại tải đề' : 'Quay lại Tạo kỳ thi'} backDisabled={saving}
                    onBack={() => { setMode('review'); onBack() }} />
                <section className="exam-card exam-review-pane" aria-labelledby="exam-review-questions-title">
                    <header className="exam-review-toolbar" inert={saving}>
                        <div className="exam-review-pdf-heading">
                            <h2 id="exam-review-questions-title">Cấu trúc và đáp án</h2>
                            {mode === 'worksheet' && <span className="exam-review-pdf-overview">{parts.length} phần · {questionCount} câu{totalPoints && ` · Tổng: ${totalPoints} điểm`}</span>}
                        </div>
                        {mode === 'worksheet' && !published && (
                            <button className="exam-button" id="exam-review-add-part" type="button" onClick={addPart} disabled={preparingWorksheet}>
                                <Plus aria-hidden="true" /> Thêm phần
                            </button>
                        )}
                        {!published && <div className="exam-review-pdf-views" role="group" aria-label="Cách duyệt đề PDF">
                            <button className="exam-button" type="button" aria-pressed={mode === 'review'} onClick={() => setMode('review')}>Duyệt câu</button>
                            <button className="exam-button" type="button" aria-pressed={mode === 'worksheet'} onClick={() => setMode('worksheet')}>Phiếu trả lời</button>
                        </div>}
                    </header>
                    <div className="exam-review-pdf-parts" ref={reviewBody} inert={saving || restoring}>
                        {mode === 'worksheet' && preparingWorksheet && <p role="status" className="exam-review-note">Đang chuẩn bị phiếu trả lời…</p>}
                        {!published && mode === 'worksheet' && !preparingWorksheet && !worksheetParts && !canApply && (
                            <p className="exam-review-note">{suggestedParts.length
                                ? 'Đề vượt giới hạn số phần hoặc số câu của một phiếu. Cô có thể khai phiếu thủ công.'
                                : 'Chưa nhận diện được câu từ PDF. Cô có thể khai phiếu thủ công.'}</p>
                        )}
                        {mode === 'worksheet' && !preparingWorksheet && detectedExams.length > 1 && (
                            <div className="exam-review-pdf-selectors">
                                <label>Đề trong PDF
                                    <select value={worksheetExam} onChange={event => chooseWorksheetExam(Number(event.target.value))}>
                                        {detectedExams.map(exam => <option key={exam} value={exam}>Đề {exam}</option>)}
                                    </select>
                                </label>
                            </div>
                        )}
                        {(!published || worksheetParts) && (mode === 'worksheet' || worksheetParts !== null) && <form id="exam-pdf-worksheet" className="exam-review-pdf-worksheet" ref={worksheet}
                            hidden={mode !== 'worksheet' || preparingWorksheet} noValidate onSubmit={usePaper} onChange={() => {
                                worksheetChanged.current = true
                                setWorksheetParts(previous => previous ?? parts)
                                setSaveError('')
                                setSavedMessage('')
                            }}>
                            {scoredParts.map(({ part, scoring }, index) => (
                                <TeacherPdfWorksheetPart
                                    key={part.id}
                                    id={part.id}
                                    index={index}
                                    kind={part.kind}
                                    count={part.count}
                                    numbers={part.numbers}
                                    missing={part.missing}
                                    answers={part.answers}
                                    statementCounts={part.statementCounts}
                                    scoring={scoring}
                                    locked={published}
                                    onCount={count => updateWorksheetPart(part.id, current => ({ ...current, count }))}
                                    onKind={kind => void changePartKind(part, kind)}
                                    onStatements={(question, count) => updateWorksheetPart(part.id, current => ({
                                        ...current,
                                        answers: current.answers?.map((answer, index) => index === question ? answer.slice(0, count) : answer),
                                        statementCounts: { ...current.statementCounts, [question]: count },
                                    }))}
                                    onAnswer={(question, values) => changeWorksheetAnswer(part, question, values)}
                                    onScore={score => editPartScore(part, score)}
                                    onRemove={!published && parts.length > 1 ? () => void removePart(part, index) : undefined}
                                />
                            ))}
                        </form>}
                        {mode === 'review' && <TeacherPdfQuestionReview review={{ ...review, question: cardQuestion }} document={pdf} partScore={activeScoredPart?.scoring}
                            worksheetAnswers={worksheetAnswers} onDraftChange={changeQuestionDraft} onKindChange={changeQuestionKind}
                            onPartScore={score => activeScoredPart && editPartScore(activeScoredPart.part, score)} onOpenWorksheet={openWorksheet}
                            tags={tagKey && !practice && !published && cardQuestion && <TeacherReviewQuestionTags number={cardQuestion.number} folders={folders} value={tags[tagKey]}
                                onChange={value => {
                                    worksheetChanged.current = true
                                    setTags(current => ({ ...current, [tagKey]: value }))
                                }} />} />}
                    </div>
                    <footer className="exam-review-footer" aria-busy={saving}>
                        {mode === 'review' ? (
                            review.nextQuestion ? (
                                <button className="exam-button exam-primary exam-review-next" type="button" onClick={() => {
                                    review.goNext()
                                    reviewBody.current?.scrollTo({ top: 0 })
                                }}>
                                    <span>Câu tiếp theo</span>
                                    <ChevronRight aria-hidden="true" />
                                </button>
                            ) : review.question && (
                                <button className="exam-button exam-primary" type="button" onClick={openWorksheet}>
                                    Sang phiếu trả lời
                                </button>
                            )
                        ) : (
                            <>
                                {confirmation && <TeacherAnswerConfirmation {...confirmation} />}
                                {saveError && <p ref={errorMessage} role="alert" tabIndex={-1} className="exam-wizard-error">{saveError}</p>}
                                {savedMessage && <p role="status" className="exam-review-note">{savedMessage}</p>}
                                {!savedMessage && <p className="exam-review-note">{bankOnly ? 'Sau khi lưu, đề chỉ hiển thị cho giáo viên.' : practice ? 'Lưu đề vào kho tự luyện của em.' : published ? 'Chỉ chấm lại các bài đã nộp trong kỳ thi này.' : 'Lưu phiếu hiện tại và gắn đề PDF vào kỳ thi nháp.'}</p>}
                                {!published && worksheetParts && canUseSuggestions(worksheetSuggestions) && <button className="exam-button" type="button" disabled={saving} onClick={applySuggestions}>Dùng gợi ý</button>}
                                <button className="exam-button exam-primary" type="submit" form="exam-pdf-worksheet" disabled={saving || preparingWorksheet}>
                                    <Check aria-hidden="true" /> {saving ? 'Đang lưu đề…' : published ? 'Lưu thay đổi' : bankOnly ? 'Lưu vào Kho đề' : practice ? 'Lưu đề' : 'Dùng đề này'}
                                </button>
                            </>
                        )}
                    </footer>
                </section>
            </div>
        </section>
    )
}
