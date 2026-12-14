'use client'

import { Check, ChevronRight, Plus } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { getPaperScoring, type PaperScoring } from '../../../../scoring/services/paperScoringService'
import { usePdfDocument } from '../../components/TeacherPdfPages'
import {
    changedPublishedAnswers, getSavedReviewPaper, reviewPaperError, saveReviewPaper, updatePublishedAnswers,
    type AttachedExamPaper, type PaperAnswer, type SavedReviewPaper,
} from '../../services/reviewPaperService'
import { buildReviewScoring, restoreReviewPartScore, reviewPartScore, reviewTotalPoints, type ReviewPartScore } from '../../reviewScoring'
import {
    canRestoreWorksheet, canUseSuggestions, emptyWorksheet, pdfPartScore, pdfPartScoreKey, readWorksheetSections,
    restoreWorksheetParts, withMissingQuestions, type WorksheetPart,
} from '../pdfWorksheetParts'
import type { PdfQuestionDraft } from './TeacherPdfQuestionCard'
import { TeacherPdfQuestionReview } from './TeacherPdfQuestionReview'
import { TeacherPdfSourcePane } from './TeacherPdfSourcePane'
import { readPdfWorksheetAnswers, TeacherPdfWorksheetPart } from './TeacherPdfWorksheet'
import { usePdfQuestionReview, type ReviewablePdfKind } from '../usePdfQuestionReview'

/**
 * Duyệt đề PDF. Tab "Duyệt câu" xem từng câu bộ đọc tìm được; tab "Phiếu trả lời" khai số câu, loại câu, đáp án và
 * điểm từng phần rồi lưu thành đề. Khi không có `onUsePaper` (đề đã phát hành) chỉ cho sửa đáp án và chấm lại.
 */
export function TeacherPdfReview({ pdfUrl, filename, sourceFileId, savedPaperId, open, onBack, onUsePaper }: {
    pdfUrl: string
    filename: string
    sourceFileId: number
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
    const publishedPaper = useRef<SavedReviewPaper | null>(null)
    const worksheetChanged = useRef(false)
    const worksheet = useRef<HTMLFormElement>(null)
    const reviewBody = useRef<HTMLDivElement>(null)
    const saveErrorMessage = useRef<HTMLParagraphElement>(null)
    const saveRequest = useRef<{ fingerprint: string; key: string } | null>(null)
    const saveInProgress = useRef(false)
    const [restoring, setRestoring] = useState(savedPaperId !== null)
    const [mode, setMode] = useState<'review' | 'worksheet'>(published ? 'worksheet' : 'review')
    const [worksheetParts, setWorksheetParts] = useState<WorksheetPart[] | null>(null)
    const [partScores, setPartScores] = useState<Record<string, ReviewPartScore>>({})
    const [saving, setSaving] = useState(false)
    const [saveError, setSaveError] = useState('')
    const [savedMessage, setSavedMessage] = useState('')
    const pdf = usePdfDocument(pdfUrl)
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
    const preparingWorksheet = restoring || (!published && review.result === null && worksheetParts === null)

    useEffect(() => {
        if (initialPaperId.current === null) return
        const controller = new AbortController()
        void getSavedReviewPaper(initialPaperId.current, sourceFileId, controller.signal).then(async paper => {
            if (controller.signal.aborted) return
            if (!paper) {
                if (published) setSaveError('Không tìm thấy phiếu trả lời đã chốt cho tệp PDF này.')
                return
            }
            if (!canRestoreWorksheet(paper)) {
                setSaveError('Không thể khôi phục phiếu có nhiều loại câu trong cùng một phần.')
                return
            }
            const response = await getPaperScoring(paper.paper_id, controller.signal)
            if (controller.signal.aborted) return
            if (published) publishedPaper.current = paper
            const restored = restoreWorksheetParts(paper)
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
    }, [published, sourceFileId])

    function openWorksheet() {
        setMode('worksheet')
        requestAnimationFrame(() => worksheet.current?.querySelector('input')?.focus())
    }

    function applySuggestions() {
        if (!canUseSuggestions(worksheetSuggestions)) return
        if (worksheetParts && questionCount > 0 && !window.confirm('Thay các phần và đáp án trong phiếu bằng gợi ý từ PDF?')) return
        worksheetChanged.current = true
        setWorksheetParts(worksheetSuggestions.map(part => ({ ...part, id: nextPartId.current++ })))
        openWorksheet()
    }

    function chooseWorksheetExam(exam: number) {
        if (exam === worksheetExam) return
        const index = sections.findIndex(item => (item.exam ?? 1) === exam)
        if (index < 0 || (worksheetParts && worksheetChanged.current
            && !window.confirm('Đổi đề sẽ thay phiếu trả lời đang chỉnh. Tiếp tục?'))) return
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

    function changeQuestionKind(kind: ReviewablePdfKind) {
        if (!review.changeSectionKind(kind, reviewedPart?.answers?.some(answers => answers.some(Boolean)))) return
        worksheetChanged.current = true
        if (worksheetParts && reviewedPart) {
            updateWorksheetPart(reviewedPart.id, part => ({ ...part, kind, answers: undefined, statementCounts: undefined }))
        }
    }

    function addPart() {
        worksheetChanged.current = true
        const id = nextPartId.current++
        setWorksheetParts(previous => [...(previous ?? parts), { id, count: 0, kind: 'multiple_choice' }])
        requestAnimationFrame(() => worksheet.current?.lastElementChild?.querySelector('select')?.focus())
    }

    function showSaveError(message: string) {
        setSaveError(message)
        requestAnimationFrame(() => saveErrorMessage.current?.focus())
    }

    async function savePublishedAnswers(form: HTMLFormElement) {
        const paper = publishedPaper.current
        if (!paper || saveInProgress.current) return
        const data = new FormData(form)
        let changed: Record<string, PaperAnswer>
        try {
            changed = changedPublishedAnswers(paper, Object.assign({}, ...paper.sections.map((section, index) =>
                readPdfWorksheetAnswers(data, index + 1, section.questions, paper.answers))))
        } catch (error) {
            if (!(error instanceof Error)) throw error
            showSaveError(error.message)
            return
        }
        const count = Object.keys(changed).length
        if (!count) {
            setSavedMessage('Chưa có đáp án nào thay đổi.')
            return
        }
        if (!window.confirm(`Đổi đáp án ${count} câu và chấm lại mọi bài đã nộp theo đáp án mới?`)) return
        saveInProgress.current = true
        setSaving(true)
        setSaveError('')
        try {
            const saved = await updatePublishedAnswers(paper, changed)
            publishedPaper.current = saved
            setSavedMessage(saved.regraded ? `Đã lưu đáp án và chấm lại ${saved.regraded} bài đã nộp.` : 'Đã lưu đáp án.')
        } catch (error) {
            showSaveError(reviewPaperError(error, 'Chưa lưu được đáp án. Bấm Lưu thay đổi để thử lại.'))
        } finally {
            setSaving(false)
            saveInProgress.current = false
        }
    }

    async function usePaper(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (published) {
            await savePublishedAnswers(event.currentTarget)
            return
        }
        if (!onUsePaper || mode !== 'worksheet' || saveInProgress.current || preparingWorksheet) return
        if (!worksheetChanged.current && savedWorksheet.current) {
            onUsePaper(savedWorksheet.current, false)
            return
        }
        const title = filename.replace(/\.pdf$/i, '').trim().slice(0, 255) || 'Đề PDF'
        let paper: { title: string; source_file_id: number; sections: ReturnType<typeof readWorksheetSections> }
        let scoring: PaperScoring
        try {
            const sections = readWorksheetSections(new FormData(event.currentTarget), parts)
            paper = { title, source_file_id: sourceFileId, sections }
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
        // Gửi lại đúng phiếu cũ thì dùng lại khóa, để máy chủ không tạo hai đề.
        const fingerprint = JSON.stringify({ paper, scoring })
        const previous = saveRequest.current
        const key = previous?.fingerprint === fingerprint ? previous.key : crypto.randomUUID()
        saveRequest.current = { fingerprint, key }
        saveInProgress.current = true
        setSaving(true)
        setSaveError('')
        try {
            const saved = await saveReviewPaper(paper, key, scoring)
            const stored = Object.fromEntries(scoring.sections.map((item, index) =>
                [pdfPartScoreKey(parts[index]), restoreReviewPartScore(item)]))
            setPartScores(previous => ({ ...previous, ...stored }))
            const attached = { id: saved.paper_id, title, sourceFileId, missing: saved.missing.length }
            savedWorksheet.current = attached
            setWorksheetParts(parts)
            worksheetChanged.current = false
            onUsePaper(attached, false)
        } catch (error) {
            showSaveError(reviewPaperError(error))
        } finally {
            setSaving(false)
            saveInProgress.current = false
        }
    }

    return (
        <section id="exam-review" aria-labelledby="exam-review-title" data-pdf="">
            <h1 id="exam-review-title" className="sr-only">Duyệt đề</h1>
            <div className="exam-review-grid">
                <TeacherPdfSourcePane pdfUrl={pdfUrl} document={pdf} jump={review.jump} open={open}
                    backLabel={published ? 'Quay lại Cài đặt kỳ thi' : 'Quay lại Tạo kỳ thi'} backDisabled={saving}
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
                                    onKind={kind => updateWorksheetPart(part.id, current => ({ ...current, kind, answers: undefined, statementCounts: undefined }))}
                                    onStatements={(question, count) => updateWorksheetPart(part.id, current => ({
                                        ...current,
                                        answers: current.answers?.map((answer, index) => index === question ? answer.slice(0, count) : answer),
                                        statementCounts: { ...current.statementCounts, [question]: count },
                                    }))}
                                    onAnswer={(question, values) => changeWorksheetAnswer(part, question, values)}
                                    onScore={score => editPartScore(part, score)}
                                    onRemove={!published && parts.length > 1 ? () => {
                                        worksheetChanged.current = true
                                        setWorksheetParts(previous => (previous ?? parts).filter(item => item.id !== part.id))
                                    } : undefined}
                                />
                            ))}
                        </form>}
                        {mode === 'review' && <TeacherPdfQuestionReview review={{ ...review, question: cardQuestion }} document={pdf} partScore={activeScoredPart?.scoring}
                            worksheetAnswers={worksheetAnswers} onDraftChange={changeQuestionDraft} onKindChange={changeQuestionKind}
                            onPartScore={score => activeScoredPart && editPartScore(activeScoredPart.part, score)} onOpenWorksheet={openWorksheet} />}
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
                                {saveError && <p ref={saveErrorMessage} role="alert" tabIndex={-1} className="exam-wizard-error">{saveError}</p>}
                                {savedMessage && <p role="status" className="exam-review-note">{savedMessage}</p>}
                                {!savedMessage && <p className="exam-review-note">{published ? 'Lưu đáp án mới và chấm lại các bài đã nộp.' : 'Lưu phiếu hiện tại và gắn đề PDF vào kỳ thi nháp.'}</p>}
                                {!published && worksheetParts && canUseSuggestions(worksheetSuggestions) && <button className="exam-button" type="button" disabled={saving} onClick={applySuggestions}>Dùng gợi ý</button>}
                                <button className="exam-button exam-primary" type="submit" form="exam-pdf-worksheet" disabled={saving || preparingWorksheet}>
                                    <Check aria-hidden="true" /> {saving ? 'Đang lưu đề…' : published ? 'Lưu thay đổi' : 'Dùng đề này'}
                                </button>
                            </>
                        )}
                    </footer>
                </section>
            </div>
        </section>
    )
}
