import { Check, ChevronLeft, Download } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { getPaperScoring, type PaperScoring } from '../../../scoring/paperScoringService'
import { ReviewPartOptions } from '../reviewParts'
import { TeacherReviewQuestionStrip } from '../TeacherReviewQuestionStrip'
import { TeacherReviewSectionPoints, TeacherReviewTrueFalseScoring } from '../TeacherReviewSectionScoring'
import {
    buildDocxPaperQuestion, docxPartScore, emptyDraft, hasCompleteDocxAnswer, publishedDocxAnswers, publishedDocxReview,
    restoreDocxReview, suggestedDocxDrafts, type DocxDraft,
} from './docxPaper'
import { buildReviewScoring, restoreReviewPartScore, reviewTotalPoints, type ReviewPartScore } from '../reviewScoring'
import {
    changedPublishedAnswers, getSavedReviewPaper, reviewPaperError, saveReviewPaper, updatePublishedAnswers,
    type AttachedExamPaper, type PaperAnswer, type SavedReviewPaper,
} from '../reviewPaperService'
import { TeacherDocxAnswerSheet } from './TeacherDocxAnswerSheet'
import { TeacherDocxQuestionCard } from './TeacherDocxQuestionCard'
import { TeacherDocxSourcePreview } from './TeacherDocxSourcePreview'
import { loadDocxReview, type DocxReviewResult } from '../../sourceFileService'

/**
 * Duyệt đề Word: xem đề gốc, đặt đáp án và điểm từng phần rồi lưu thành đề. Tệp có nhiều đề thì lưu từng đề.
 * Khi không có `onUsePaper` (đề đã phát hành) chỉ cho sửa đáp án và chấm lại.
 */
export function TeacherDocxReview({ url, file, filename, sourceFileId, savedPaperId, open, onBack, onUsePaper, shuffleQuestions }: {
    url: string
    file: File
    filename: string
    sourceFileId: number
    savedPaperId: number | null
    open: boolean
    onBack: () => void
    onUsePaper?: (paper: AttachedExamPaper, otherEdits: boolean) => void
    // Lựa chọn đảo câu của kỳ thi nháp; không truyền (đề đã phát hành) thì không hiện.
    shuffleQuestions?: boolean | null
}) {
    const published = !onUsePaper
    const backButton = useRef<HTMLButtonElement>(null)
    const saveRequests = useRef(new Map<number, { fingerprint: string; key: string }>())
    const savedDrafts = useRef<Record<string, DocxDraft>>({})
    // Bản nháp tự điền từ gợi ý của bộ đọc. Câu còn giữ đúng bản này (cô chưa sửa) hiện nhãn Tự điền.
    const suggestedDrafts = useRef<Record<string, DocxDraft>>({})
    const savedPartScores = useRef<Record<number, ReviewPartScore>>({})
    const initialPaperId = useRef(savedPaperId)
    const savedPapers = useRef(new Map<number, AttachedExamPaper>())
    // Đề đã phát hành đang sửa đáp án: mã câu và phiên bản để gửi đúng đề.
    const publishedPaper = useRef<SavedReviewPaper | null>(null)
    const saveInProgress = useRef(false)
    const errorMessage = useRef<HTMLParagraphElement>(null)
    const [result, setResult] = useState<DocxReviewResult | 'failed' | null>(null)
    const [attempt, setAttempt] = useState(0)
    // Từng câu: xem nội dung và đặt đáp án từng câu. Phiếu: điền nhanh mọi câu của đề đang chọn.
    const [mode, setMode] = useState<'question' | 'sheet'>('question')
    const [partIndex, setPartIndex] = useState(0)
    const [questionIndex, setQuestionIndex] = useState(0)
    const [visitedQuestions, setVisitedQuestions] = useState<Set<string>>(() => new Set())
    const [drafts, setDrafts] = useState<Record<string, DocxDraft>>({})
    const [partScores, setPartScores] = useState<Record<number, ReviewPartScore>>({})
    const [saving, setSaving] = useState(false)
    const [saveError, setSaveError] = useState('')
    const [savedMessage, setSavedMessage] = useState('')
    const [loadError, setLoadError] = useState('')
    const parts = result && result !== 'failed' ? result.sections.filter((part) => part.questions.length) : []
    const part = parts[partIndex]
    const question = part?.questions[questionIndex]
    const key = `${partIndex}:${questionIndex}`
    const currentExam = part?.exam ?? 1
    const hasMultipleExams = parts.some((item) => (item.exam ?? 1) !== currentExam)
    const activeScore = part && docxPartScore(part.questions, partIndex, drafts, partScores[partIndex])
    const examParts = parts.flatMap((item, index) => (item.exam ?? 1) === currentExam ? [{ item, index }] : [])
    const scoreOf = (index: number) => docxPartScore(parts[index].questions, index, drafts, partScores[index])
    const totalPoints = reviewTotalPoints(examParts.map(({ index }) => scoreOf(index)))
    const examQuestionCount = examParts.reduce((count, { item }) => count + item.questions.length, 0)
    const examAnsweredCount = examParts.reduce((count, { item, index }) => count + item.questions.filter((entry, questionIndex) =>
        hasCompleteDocxAnswer(entry, drafts[`${index}:${questionIndex}`])).length, 0)
    const exams = [...new Set(parts.map(item => item.exam ?? 1))]
    // Tệp có dấu đáp án hoặc lời giải (kể cả lời giải tự luận): nếu học sinh xem nguyên trang sẽ thấy hết.
    const fileHasAnswers = parts.some(item => item.questions.some(entry => entry.has_solution || entry.answer.status !== 'missing'))
    const isAutoFilled = (draftKey: string) => drafts[draftKey] !== undefined && drafts[draftKey] === suggestedDrafts.current[draftKey]
    const examAutoFilledCount = examParts.reduce((count, { item, index }) =>
        count + item.questions.filter((_, questionIndex) => isAutoFilled(`${index}:${questionIndex}`)).length, 0)

    function editPartScore(score: ReviewPartScore, index = partIndex) {
        setSaveError('')
        setPartScores(previous => ({ ...previous, [index]: score }))
    }

    function editDraft(draftKey: string, draft: DocxDraft) {
        setSaveError('')
        setSavedMessage('')
        setDrafts(previous => ({ ...previous, [draftKey]: draft }))
    }

    // Từ phiếu mở đúng câu ở chế độ từng câu (câu có cảnh báo, câu chưa rõ loại, câu lỗi khi lưu).
    function openQuestion(nextPart: number, nextQuestion: number) {
        setMode('question')
        selectQuestion(nextPart, nextQuestion)
    }

    function hasPartEdits(item: typeof parts[number], index: number) {
        return JSON.stringify(partScores[index]) !== JSON.stringify(savedPartScores.current[index]) || item.questions.some((_, questionIndex) =>
            drafts[`${index}:${questionIndex}`] !== savedDrafts.current[`${index}:${questionIndex}`])
    }

    function showSaveError(message: string) {
        setSaveError(message)
        requestAnimationFrame(() => errorMessage.current?.focus())
    }

    function selectQuestion(nextPart: number, nextQuestion: number) {
        if (nextPart === partIndex && nextQuestion === questionIndex) return
        if (question) setVisitedQuestions((visited) => visited.has(key) ? visited : new Set(visited).add(key))
        setPartIndex(nextPart)
        setQuestionIndex(nextQuestion)
    }

    useEffect(() => { if (open) backButton.current?.focus() }, [open])
    useEffect(() => {
        const controller = new AbortController()
        let scoringFailed = false
        void Promise.all([
            published ? null : loadDocxReview(sourceFileId, controller.signal),
            getSavedReviewPaper(initialPaperId.current, sourceFileId, controller.signal),
        ]).then(async ([sourceReview, paper]) => {
            if (controller.signal.aborted) return
            const value = published && paper ? publishedDocxReview(paper) : sourceReview
            if (!value) {
                setLoadError('Không tìm thấy đề Word đã chốt.')
                setResult('failed')
                return
            }
            if (paper) {
                const saved = restoreDocxReview(value, paper, published)
                if (saved) {
                    const response = await getPaperScoring(paper.paper_id, controller.signal).catch((error: unknown) => {
                        scoringFailed = true
                        throw error
                    })
                    if (controller.signal.aborted) return
                    if (response.custom) {
                        const restored = Object.fromEntries(saved.partIndexes.map((index, sectionIndex) =>
                            [index, restoreReviewPartScore(response.scoring.sections[sectionIndex])]))
                        savedPartScores.current = { ...restored }
                        setPartScores(restored)
                    }
                    savedDrafts.current = saved.drafts
                    if (published) publishedPaper.current = paper
                    setDrafts(saved.drafts)
                    setPartIndex(saved.partIndexes[0])
                    // Đề lưu theo thang cũ không dùng lại được: bấm "Dùng đề này" sẽ tạo đề mới với thang theo quy tắc hiện tại.
                    if (response.custom) {
                        savedPapers.current.set(saved.exam, {
                            id: paper.paper_id, title: paper.title, sourceFileId, missing: paper.missing.length,
                        })
                    }
                } else {
                    if (published) {
                        setLoadError('Không mở được nội dung đề Word đã chốt.')
                        setResult('failed')
                        return
                    }
                    setSaveError('Không đối chiếu được đề đã lưu với tệp Word hiện tại. Hãy kiểm tra trước khi dùng đề mới.')
                }
            }
            if (!published) {
                // Tự điền câu chưa có đáp án; đáp án đã lưu hoặc cô đã điền luôn được giữ.
                const suggested = suggestedDocxDrafts(value)
                suggestedDrafts.current = suggested
                setDrafts(previous => ({ ...suggested, ...previous }))
            }
            setResult(value)
        }).catch(() => {
            if (controller.signal.aborted) return
            setLoadError(scoringFailed ? 'Chưa tải được thang điểm của đề đã lưu.' : '')
            setResult('failed')
        })
        return () => controller.abort()
    }, [sourceFileId, attempt, published])

    async function savePublishedAnswers() {
        const paper = publishedPaper.current
        if (!paper || saveInProgress.current) return
        let changed: Record<string, PaperAnswer>
        try {
            changed = changedPublishedAnswers(paper, publishedDocxAnswers(paper, drafts))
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
            saveInProgress.current = false
            setSaving(false)
        }
    }

    async function usePaper(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (published) {
            await savePublishedAnswers()
            return
        }
        if (!onUsePaper) return
        if (!part || saveInProgress.current) return

        const existing = savedPapers.current.get(currentExam)
        if (existing && !examParts.some(({ item, index }) => hasPartEdits(item, index))) {
            onUsePaper(existing, parts.some(hasPartEdits))
            return
        }
        const sections = []
        for (const { item: section, index } of examParts) {
            const questions = []
            for (const [itemIndex, item] of section.questions.entries()) {
                try {
                    questions.push(buildDocxPaperQuestion(item, drafts[`${index}:${itemIndex}`] ?? emptyDraft))
                } catch (error) {
                    if (!(error instanceof Error)) throw error
                    openQuestion(index, itemIndex)
                    showSaveError(`Câu ${item.number}: ${error.message}`)
                    return
                }
            }
            sections.push({ title: section.title, questions })
        }

        const suffix = hasMultipleExams ? ` · Đề ${currentExam}` : ''
        const title = filename.replace(/\.docx$/i, '').trim().slice(0, 240) + suffix || 'Đề Word'
        const paper = { title, source_file_id: sourceFileId, sections }
        // Luôn gửi thang theo quy tắc mới, kể cả khi cô chưa sửa điểm hay công tắc (dùng điểm phần gợi ý).
        let scoring: PaperScoring
        try {
            scoring = buildReviewScoring(examParts.map(({ index }) => scoreOf(index)))
        } catch (error) {
            if (!(error instanceof Error)) throw error
            showSaveError(error.message)
            return
        }
        const fingerprint = JSON.stringify({ paper, scoring })
        const previousRequest = saveRequests.current.get(currentExam)
        const clientKey = previousRequest?.fingerprint === fingerprint ? previousRequest.key : crypto.randomUUID()
        saveRequests.current.set(currentExam, { fingerprint, key: clientKey })
        saveInProgress.current = true
        setSaving(true)
        setSaveError('')
        try {
            const saved = await saveReviewPaper(paper, clientKey, scoring)
            const storedScores = Object.fromEntries(scoring.sections.map((section, sectionIndex) =>
                [examParts[sectionIndex].index, restoreReviewPartScore(section)]))
            Object.assign(savedPartScores.current, storedScores)
            setPartScores(previous => ({ ...previous, ...storedScores }))
            for (const { item, index } of examParts) {
                item.questions.forEach((_, i) => {
                    const draftKey = `${index}:${i}`
                    if (drafts[draftKey]) savedDrafts.current[draftKey] = drafts[draftKey]
                })
            }
            const otherEdits = parts.some((item, index) => (item.exam ?? 1) !== currentExam && hasPartEdits(item, index))
            const attached = { id: saved.paper_id, title, sourceFileId, missing: saved.missing.length }
            savedPapers.current.set(currentExam, attached)
            onUsePaper(attached, otherEdits)
        } catch (error) {
            showSaveError(reviewPaperError(error))
        } finally {
            saveInProgress.current = false
            setSaving(false)
        }
    }

    return (
        <section id="exam-review" className="exam-docx-review" aria-labelledby="exam-review-title">
            <h1 id="exam-review-title" className="sr-only">Duyệt đề Word</h1>
            <div className="exam-review-grid">
                <section className="exam-card exam-review-pane" aria-labelledby="exam-docx-source-title">
                    <header className="exam-review-toolbar">
                        <div className="exam-review-source-heading">
                            <button ref={backButton} className="exam-button" type="button" aria-label={published ? 'Quay lại Cài đặt kỳ thi' : 'Quay lại Tạo kỳ thi'} onClick={onBack} disabled={saving}>
                                <ChevronLeft aria-hidden="true" />
                            </button>
                            <h2 id="exam-docx-source-title">Đề gốc</h2>
                        </div>
                        <a className="exam-button" href={url} download={filename} aria-label="Tải tệp Word gốc"><Download aria-hidden="true" /></a>
                    </header>
                    {open && <TeacherDocxSourcePreview file={file} url={url} sourceFileId={sourceFileId} />}
                </section>
                <section className="exam-card exam-review-pane" aria-labelledby="exam-docx-questions-title">
                    <header className="exam-review-toolbar">
                        <div className="exam-review-pdf-heading">
                            <h2 id="exam-docx-questions-title">Đặt đáp án</h2>
                            {totalPoints && <span className="exam-review-pdf-overview">Tổng: {totalPoints} điểm</span>}
                            {shuffleQuestions !== undefined && <span className="exam-review-pdf-overview">
                                {shuffleQuestions === false ? 'Không đảo câu' : 'Đảo câu'}
                            </span>}
                        </div>
                        {parts.length > 0 && <div className="exam-review-pdf-views" role="group" aria-label="Cách đặt đáp án đề Word">
                            <button className="exam-button" type="button" aria-pressed={mode === 'question'} onClick={() => setMode('question')}>Từng câu</button>
                            <button className="exam-button" type="button" aria-pressed={mode === 'sheet'} onClick={() => setMode('sheet')}>Phiếu đáp án</button>
                        </div>}
                    </header>
                    <div className="exam-review-pdf-parts" inert={saving}>
                        {result === 'failed' && (
                            <>
                                <p role="alert">{loadError || 'Chưa tải được nội dung duyệt đề Word.'}</p>
                                <button className="exam-button" type="button" onClick={() => {
                                    setResult(null)
                                    setAttempt((previous) => previous + 1)
                                }}>Thử đọc lại</button>
                            </>
                        )}
                        {result === null && <p role="status">Đang đọc câu hỏi trong Word…</p>}
                        {result && result !== 'failed' && !question && <p role="status">Chưa tìm được câu hỏi trong tệp Word.</p>}
                        {result && result !== 'failed' && result.exam_code && <p className="exam-review-note">Mã đề {result.exam_code}</p>}
                        {shuffleQuestions === false && fileHasAnswers && <p className="exam-review-note exam-docx-answers-warning">
                            Tệp có sẵn đáp án hoặc lời giải. Học sinh chỉ xem từng câu (không thấy dấu đánh dấu hay lời giải),
                            không được xem nguyên trang đề để tránh lộ đáp án. Muốn cho xem nguyên trang, hãy tải bản đề không có đáp án.
                        </p>}
                        {result && result !== 'failed' && result.flags.filter(flag => flag.code === 'no_answer_marks').map(flag => (
                            <p key={flag.code} className="exam-review-note">{flag.message}</p>
                        ))}
                        {question && mode === 'sheet' && (
                            <>
                                <div className="exam-docx-sheet-summary">
                                    {hasMultipleExams && (
                                        <label>
                                            Đề
                                            <select value={currentExam} onChange={(event) => {
                                                const next = parts.findIndex(item => (item.exam ?? 1) === Number(event.target.value))
                                                if (next >= 0) selectQuestion(next, 0)
                                            }}>
                                                {exams.map(exam => <option key={exam} value={exam}>Đề {exam}</option>)}
                                            </select>
                                        </label>
                                    )}
                                    <p className="exam-review-note">Đã có đáp án <strong>{examAnsweredCount}/{examQuestionCount}</strong></p>
                                </div>
                                {examAutoFilledCount > 0 && <p className="exam-review-note">
                                    Đã tự điền {examAutoFilledCount} câu theo dấu đánh dấu hoặc lời giải trong tệp. Cô kiểm lại các ô có nhãn Tự điền trước khi dùng đề.
                                </p>}
                                <TeacherDocxAnswerSheet parts={parts} exam={currentExam} drafts={drafts} scoreOf={scoreOf} locked={published} isAutoFilled={isAutoFilled}
                                    onDraft={editDraft} onScore={(index, score) => editPartScore(score, index)} onOpenQuestion={openQuestion} />
                            </>
                        )}
                        {question && activeScore && mode === 'question' && (
                            <>
                                <div className="exam-review-pdf-selectors exam-review-scored-selectors">
                                    <label>
                                        Phần
                                        <select value={partIndex} onChange={(event) => selectQuestion(Number(event.target.value), 0)}>
                                            <ReviewPartOptions parts={parts} />
                                        </select>
                                    </label>
                                    <TeacherReviewSectionPoints points={activeScore.score.points}
                                        onChange={published ? undefined : points => editPartScore({ ...activeScore.score, points })} />
                                </div>
                                {part.flags?.map(flag => <p key={flag.code} className="exam-review-note">{flag.message}</p>)}
                                {activeScore.trueFalse && <TeacherReviewTrueFalseScoring
                                    score={activeScore.score} onChange={published ? undefined : editPartScore} />}
                                <TeacherReviewQuestionStrip
                                    questions={part.questions.map((item, index) => ({
                                        number: item.number,
                                        reviewed: hasCompleteDocxAnswer(item, drafts[`${partIndex}:${index}`]),
                                        visited: visitedQuestions.has(`${partIndex}:${index}`),
                                    }))}
                                    currentIndex={questionIndex}
                                    onSelect={(index) => selectQuestion(partIndex, index)}
                                    completedLabel="Đã có đáp án"
                                />
                                <TeacherDocxQuestionCard key={key} sourceFileId={sourceFileId} question={question} draft={drafts[key] ?? emptyDraft}
                                    contentLocked={published}
                                    onChange={(draft) => editDraft(key, draft)} />
                            </>
                        )}
                    </div>
                    <footer>
                        {saveError && <p ref={errorMessage} role="alert" tabIndex={-1} className="exam-wizard-error">{saveError}</p>}
                        {savedMessage && <p role="status" className="exam-review-note">{savedMessage}</p>}
                        <form className="exam-review-footer" onSubmit={usePaper} aria-busy={saving}>
                            {question && (
                                <>
                                    {!savedMessage && <p className="exam-review-note">
                                        {published ? 'Lưu đáp án mới và chấm lại các bài đã nộp.'
                                            : hasMultipleExams ? `Lưu và gắn Đề ${currentExam} vào kỳ thi nháp.` : 'Lưu và gắn đề vào kỳ thi nháp.'}
                                    </p>}
                                    <button className="exam-button exam-primary" type="submit" disabled={saving}>
                                        <Check aria-hidden="true" /> {saving ? 'Đang lưu đề…' : published ? 'Lưu thay đổi' : 'Dùng đề này'}
                                    </button>
                                </>
                            )}
                        </form>
                    </footer>
                </section>
            </div>
        </section>
    )
}
