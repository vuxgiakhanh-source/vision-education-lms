'use client'

import { Check, ChevronLeft, ChevronRight, ExternalLink, Plus } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { getPaperScoring, type PaperScoring } from '../../scoring/paperScoringService'
import { TeacherPdfPages, usePdfDocument } from './TeacherPdfPages'
import { TeacherPdfQuestionCard, type PdfQuestionDraft } from './TeacherPdfQuestionCard'
import { readPdfWorksheetAnswers, readPdfWorksheetQuestions, TeacherPdfWorksheetPart, type WorksheetQuestionKind } from './TeacherPdfWorksheet'
import { TeacherReviewQuestionStrip } from './TeacherReviewQuestionStrip'
import { TeacherReviewSectionPoints, TeacherReviewTrueFalseScoring } from './TeacherReviewSectionScoring'
import { ReviewPartOptions } from './reviewParts'
import {
    changedPublishedAnswers, getSavedReviewPaper, reviewPaperError, saveReviewPaper, updatePublishedAnswers,
    type AttachedExamPaper, type PaperAnswer, type SavedReviewPaper,
} from './reviewPaperService'
import { buildReviewScoring, restoreReviewPartScore, reviewPartScore, reviewTotalPoints, type ReviewPartScore } from './reviewScoring'
import { loadPdfReview, type PdfQuestionKind, type PdfReviewQuestion, type PdfReviewResult } from '../sourceFileService'

type PdfLocation = Pick<PdfReviewQuestion, 'page' | 'top'>
type WorksheetPart = {
    id: number
    count: number
    kind?: WorksheetQuestionKind
    answers?: string[][]
    statementCounts?: Record<number, number>
    numbers?: number[]
    /** Số câu bộ đọc không thấy trên PDF, đã thêm vào phiếu để cô đối chiếu. */
    missing?: number[]
    source?: PdfLocation
}
type ReviewablePdfKind = Exclude<PdfQuestionKind, 'unknown'>
const emptyWorksheet: WorksheetPart[] = [{ id: 0, count: 0, kind: 'multiple_choice' }]

// Câu đứng ngay sau trong tệp (theo trang rồi vị trí), xét mọi phần và mọi đề, vì phần hoặc đề sau có thể bắt đầu
// ngay dưới câu cuối của phần trước.
function nextQuestionPosition(sections: PdfReviewResult['sections'], question: PdfReviewQuestion) {
    let next: PdfReviewQuestion | undefined
    for (const item of sections.flatMap((section) => section.questions)) {
        const after = item.page > question.page || (item.page === question.page && item.top > question.top)
        const closer = !next || item.page < next.page || (item.page === next.page && item.top < next.top)
        if (after && closer) next = item
    }
    return next && { page: next.page, top: next.top }
}

// Bộ đọc có thể bỏ sót câu. Số tăng dần mà hụt ít (tối đa MAX_FILLED_GAP số liền nhau) thì thêm câu thiếu vào phiếu
// để phiếu khớp số in trên đề. Hụt nhiều hơn, số lặp hoặc giảm (đánh số lại) thì giữ nguyên để cô tự sửa.
const MAX_FILLED_GAP = 3

function withMissingQuestions(detected: number[]) {
    const numbers: number[] = []
    const sources: (number | null)[] = []
    const missing: number[] = []
    detected.forEach((number, index) => {
        const previous = numbers.at(-1)
        if (previous !== undefined && number - previous > 1 && number - previous - 1 <= MAX_FILLED_GAP) {
            for (let gap = previous + 1; gap < number; gap += 1) {
                numbers.push(gap)
                sources.push(null)
                missing.push(gap)
            }
        }
        numbers.push(number)
        sources.push(index)
    })
    return { numbers, sources, missing }
}

function canUseSuggestions(parts: WorksheetPart[]) {
    return parts.length > 0 && parts.length <= 20 && parts.every(part => part.count <= 200)
        && parts.reduce((total, part) => total + part.count, 0) <= 300
}

function pdfPartScoreKey(part: WorksheetPart) {
    // Phần lấy từ đề gốc dùng chung điểm giữa hai tab và khi mở lại phiếu đã lưu.
    return part.source ? `${part.source.page}:${part.source.top}` : `worksheet:${part.id}`
}

function pdfPartScore(part: WorksheetPart, saved?: ReviewPartScore) {
    return reviewPartScore(Array.from({ length: part.count }, (_, questionIndex) => ({
        type: part.kind ?? 'unknown',
        statementCount: part.statementCounts?.[questionIndex] ?? (part.answers?.[questionIndex]?.length || 4),
    })), saved)
}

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
    const backLabel = published ? 'Quay lại Cài đặt kỳ thi' : 'Quay lại Tạo kỳ thi'
    const backButton = useRef<HTMLButtonElement>(null)
    const nextPartId = useRef(1)
    const initialPaperId = useRef(savedPaperId)
    const savedWorksheet = useRef<AttachedExamPaper | null>(null)
    // Đề đã phát hành đang sửa đáp án: mã câu và phiên bản để gửi đúng đề.
    const publishedPaper = useRef<SavedReviewPaper | null>(null)
    const worksheetChanged = useRef(false)
    const [restoring, setRestoring] = useState(savedPaperId !== null)
    const worksheet = useRef<HTMLFormElement>(null)
    const reviewBody = useRef<HTMLDivElement>(null)
    const saveErrorMessage = useRef<HTMLParagraphElement>(null)
    const saveRequest = useRef<{ fingerprint: string; key: string } | null>(null)
    const saveInProgress = useRef(false)
    const [mode, setMode] = useState<'review' | 'worksheet'>(published ? 'worksheet' : 'review')
    const [worksheetParts, setWorksheetParts] = useState<WorksheetPart[] | null>(null)
    const [partScores, setPartScores] = useState<Record<string, ReviewPartScore>>({})
    const [result, setResult] = useState<PdfReviewResult | 'failed' | null>(null)
    const [attempt, setAttempt] = useState(0)
    const [sectionIndex, setSectionIndex] = useState(0)
    const [questionIndex, setQuestionIndex] = useState(0)
    const [sectionKindOverrides, setSectionKindOverrides] = useState<Partial<Record<string, ReviewablePdfKind>>>({})
    const [drafts, setDrafts] = useState<Record<string, PdfQuestionDraft>>({})
    const [jump, setJump] = useState<{ page: number } | null>(null)
    const [saving, setSaving] = useState(false)
    const [saveError, setSaveError] = useState('')
    const [savedMessage, setSavedMessage] = useState('')
    const pdf = usePdfDocument(pdfUrl)
    const foundSections = result && result !== 'failed' ? result.sections : []
    // Mọi phần có câu của mọi đề trong tệp; bộ đọc ghi phần thuộc đề nào (exam), ô chọn phần gom theo đề.
    const sections = foundSections.filter((item) => item.questions.length > 0)
    const section = sections[sectionIndex]
    const originalQuestion = section?.questions[questionIndex]
    const sectionKey = String(sectionIndex)
    const currentExam = section?.exam ?? 1
    const detectedExams = [...new Set(sections.map(item => item.exam ?? 1))]
    const scanFlag = result && result !== 'failed'
        ? result.flags.find((flag) => flag.code === 'no_text_layer' || flag.code === 'mostly_scanned')
        : undefined
    const kindOverride = sectionKindOverrides[sectionKey]
    const question = originalQuestion && kindOverride ? { ...originalQuestion, kind: kindOverride } : originalQuestion
    const nextSectionIndex = section?.questions[questionIndex + 1] ? sectionIndex : sectionIndex + 1
    const nextQuestionIndex = nextSectionIndex === sectionIndex ? questionIndex + 1 : 0
    const nextSection = sections[nextSectionIndex]
    const nextQuestion = question && nextSection && (nextSection.exam ?? 1) === currentExam
        ? nextSection.questions[nextQuestionIndex] : undefined
    const draftKey = `${sectionKey}:${questionIndex}`
    const sectionKind = (index: number) => sectionKindOverrides[String(index)] ?? sections[index].kind
    const partsFromExam = (exam: number) => sections.flatMap((item, index): WorksheetPart[] => {
        if ((item.exam ?? 1) !== exam) return []
        const kind = sectionKind(index)
        const { page, top } = item.questions[0]
        const filled = withMissingQuestions(item.questions.map(question => question.number))
        return [{
            id: -index - 1,
            kind: kind === 'unknown' ? undefined : kind,
            count: filled.numbers.length,
            numbers: filled.numbers,
            missing: filled.missing.length ? filled.missing : undefined,
            source: { page, top },
            answers: filled.sources.map(questionIndex => questionIndex === null ? [] : drafts[`${index}:${questionIndex}`]?.answers ?? []),
        }]
    })
    const suggestedParts = partsFromExam(currentExam)
    const canApply = canUseSuggestions(suggestedParts)
    const parts = worksheetParts ?? (canApply ? suggestedParts : emptyWorksheet)
    const scoredParts = parts.map(part => ({ part, scoring: pdfPartScore(part, partScores[pdfPartScoreKey(part)]) }))
    const questionCount = parts.reduce((total, part) => total + part.count, 0)
    const firstSource = parts.find(part => part.source)?.source
    const worksheetSection = firstSource && sections.find(item => item.questions[0].page === firstSource.page && item.questions[0].top === firstSource.top)
    const worksheetExam = worksheetSection ? worksheetSection.exam ?? 1 : currentExam
    const worksheetSuggestions = worksheetExam === currentExam ? suggestedParts : partsFromExam(worksheetExam)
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
    const activePart = activeScoredPart?.part
    const activeScore = activeScoredPart?.scoring
    const worksheetQuestion = activeScoredPart && section
        ? withMissingQuestions(section.questions.map(question => question.number)).sources.indexOf(questionIndex)
        : -1
    const reviewedPart = activePart
    const linkedPart = reviewedPart && worksheetQuestion >= 0 && worksheetQuestion < reviewedPart.count
        && reviewedPart.numbers?.[worksheetQuestion] === question?.number ? reviewedPart : undefined
    const cardQuestion = linkedPart?.kind && question ? { ...question, kind: linkedPart.kind } : question
    const worksheetAnswers = linkedPart && worksheetParts
        ? linkedPart.answers?.[worksheetQuestion] ?? [] : undefined
    const totalPoints = reviewTotalPoints(scoredParts.map(({ scoring }) => scoring))
    const preparingWorksheet = restoring || (!published && result === null && worksheetParts === null)

    useEffect(() => { if (open) backButton.current?.focus() }, [open])
    useEffect(() => {
        if (published) return
        const controller = new AbortController()
        void loadPdfReview(sourceFileId, controller.signal).then(
            (value) => { if (!controller.signal.aborted) setResult(value) },
            () => { if (!controller.signal.aborted) setResult('failed') },
        )
        return () => controller.abort()
    }, [attempt, published, sourceFileId])

    useEffect(() => {
        if (initialPaperId.current === null) return
        const controller = new AbortController()
        void getSavedReviewPaper(initialPaperId.current, sourceFileId, controller.signal).then(async paper => {
            if (controller.signal.aborted) return
            if (!paper) {
                if (published) setSaveError('Không tìm thấy phiếu trả lời đã chốt cho tệp PDF này.')
                return
            }
            if (!paper.sections.length || paper.sections.some(section => !section.questions.length
                || section.questions.some(question => question.type !== section.questions[0].type))) {
                setSaveError('Không thể khôi phục phiếu có nhiều loại câu trong cùng một phần.')
                return
            }
            const response = await getPaperScoring(paper.paper_id, controller.signal)
            if (controller.signal.aborted) return
            if (published) publishedPaper.current = paper
            const restored = paper.sections.map(({ questions }, index): WorksheetPart => ({
                id: index + 1,
                count: questions.length,
                numbers: questions.map(question => question.number),
                kind: questions[0].type,
                source: questions[0].page != null && questions[0].top != null
                    ? { page: questions[0].page, top: questions[0].top } : undefined,
                answers: questions.map(question => {
                    const answer = paper.answers[question.id]
                    if (question.type !== 'true_false') return Array.isArray(answer) ? answer.slice(0, 1)
                        : typeof answer === 'string' ? [answer] : []
                    const labels = question.statements ?? ['a', 'b', 'c', 'd']
                    return labels.map(label => answer && typeof answer === 'object' && !Array.isArray(answer) && label in answer
                        ? answer[label] ? 'Đúng' : 'Sai' : '')
                }),
            }))
            if (response.custom) {
                setPartScores(Object.fromEntries(restored.map((part, index) =>
                    [pdfPartScoreKey(part), restoreReviewPartScore(response.scoring.sections[index])])))
            }
            setWorksheetParts(restored)
            nextPartId.current = paper.sections.length + 1
            // Đề lưu theo thang cũ không dùng lại được: bấm "Dùng đề này" sẽ tạo đề mới với thang theo quy tắc hiện tại.
            if (response.custom) {
                savedWorksheet.current = { id: paper.paper_id, title: paper.title, sourceFileId, missing: paper.missing.length }
            }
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

    function selectSection(index: number) {
        setSectionIndex(index)
        setQuestionIndex(0)
        setJump({ page: sections[index].questions[0].page })
    }

    function chooseWorksheetExam(exam: number) {
        if (exam === worksheetExam) return
        const index = sections.findIndex(item => (item.exam ?? 1) === exam)
        if (index < 0 || (worksheetParts && worksheetChanged.current
            && !window.confirm('Đổi đề sẽ thay phiếu trả lời đang chỉnh. Tiếp tục?'))) return
        worksheetChanged.current = true
        selectSection(index)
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
        const before = worksheetAnswers ?? drafts[draftKey]?.answers ?? []
        setDrafts(previous => ({ ...previous, [draftKey]: draft }))
        if (draft.answers.length === before.length && draft.answers.every((value, index) => value === before[index])) return
        worksheetChanged.current = true
        if (worksheetParts && linkedPart) changeWorksheetAnswer(linkedPart, worksheetQuestion, draft.answers, true)
    }

    function changeSectionKind(kind: ReviewablePdfKind) {
        const keyPrefix = `${sectionKey}:`
        const draftsInSection = Object.entries(drafts).filter(([key]) => key.startsWith(keyPrefix))
        if ((activePart?.answers?.some(answers => answers.some(Boolean))
            || draftsInSection.some(([, draft]) => draft.answers.some((answer) => answer.trim())))
            && !window.confirm('Đổi loại câu sẽ xóa đáp án đã nhập ở phần này. Tiếp tục?')) return

        worksheetChanged.current = true
        if (worksheetParts && activePart) {
            updateWorksheetPart(activePart.id, part => ({ ...part, kind, answers: undefined, statementCounts: undefined }))
        }
        setSectionKindOverrides((previous) => ({ ...previous, [sectionKey]: kind }))
        if (draftsInSection.length) {
            setDrafts((previous) => {
                const updated = { ...previous }
                for (const [key, draft] of draftsInSection) updated[key] = { ...draft, answers: [], checked: false }
                return updated
            })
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
        if (!onUsePaper) return
        if (mode !== 'worksheet' || saveInProgress.current || preparingWorksheet) return
        if (!worksheetChanged.current && savedWorksheet.current) {
            onUsePaper(savedWorksheet.current, false)
            return
        }
        if (parts.length > 20) {
            showSaveError('Một đề có tối đa 20 phần.')
            return
        }

        const data = new FormData(event.currentTarget)
        const sections = []
        for (const [index, part] of parts.entries()) {
            const count = Number(data.get(`${part.id}:count`))
            if (!Number.isInteger(count) || count < 1 || count > 200) {
                showSaveError(`Phần ${index + 1}: Nhập số câu từ 1 đến 200 hoặc bỏ phần trống.`)
                return
            }
            try {
                const questions = readPdfWorksheetQuestions(data, part.id, count, part.numbers)
                if (part.source) questions[0] = { ...questions[0], ...part.source }
                sections.push({ title: `Phần ${index + 1}`, questions })
            } catch (error) {
                if (!(error instanceof Error)) throw error
                showSaveError(`Phần ${index + 1} · ${error.message}`)
                return
            }
        }
        if (sections.reduce((total, section) => total + section.questions.length, 0) > 300) {
            showSaveError('Một đề có tối đa 300 câu.')
            return
        }

        const title = filename.replace(/\.pdf$/i, '').trim().slice(0, 255) || 'Đề PDF'
        const paper = { title, source_file_id: sourceFileId, sections }
        // Luôn gửi thang theo quy tắc mới, kể cả khi cô chưa sửa điểm hay công tắc (dùng điểm phần gợi ý).
        let scoring: PaperScoring
        try {
            scoring = buildReviewScoring(sections.map(({ questions }, index) => reviewPartScore(
                questions.map(question => ({ type: question.type, statementCount: question.statements?.length })),
                partScores[pdfPartScoreKey(parts[index])],
            )))
        } catch (error) {
            if (!(error instanceof Error)) throw error
            showSaveError(error.message)
            return
        }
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
                <section className="exam-card exam-review-pane" aria-labelledby="exam-review-source-title">
                    <header className="exam-review-toolbar">
                        <div className="exam-review-source-heading">
                            <button
                                ref={backButton}
                                className="exam-button"
                                type="button"
                                aria-label={backLabel}
                                title={backLabel}
                                disabled={saving}
                                onClick={() => { setMode('review'); onBack() }}
                            >
                                <ChevronLeft aria-hidden="true" />
                            </button>
                            <h2 id="exam-review-source-title">Đề gốc</h2>
                        </div>
                        <a
                            className="exam-button"
                            href={pdfUrl}
                            target="_blank"
                            rel="noopener"
                            aria-label="Mở PDF trong tab mới"
                            title="Mở PDF trong tab mới"
                        >
                            <ExternalLink aria-hidden="true" />
                        </a>
                    </header>
                    <div className="exam-review-viewport" role="region" tabIndex={0} aria-label="Nội dung đề gốc">
                        {open && <TeacherPdfPages document={pdf} jump={jump} />}
                    </div>
                </section>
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
                        {mode === 'review' && (
                            <div className="exam-review-pdf-suggestions">
                                {question ? (
                                    <>
                                        {scanFlag && <p className="exam-review-note" role="alert">{scanFlag.message}</p>}
                                        <div className="exam-review-pdf-selectors exam-review-scored-selectors">
                                            <label>
                                                Phần
                                                <select value={sectionIndex} onChange={event => selectSection(Number(event.target.value))}>
                                                    <ReviewPartOptions parts={sections} kindOf={sectionKind} />
                                                </select>
                                            </label>
                                            {activePart && activeScore && <TeacherReviewSectionPoints points={activeScore.score.points}
                                                onChange={points => editPartScore(activePart, { ...activeScore.score, points })} />}
                                        </div>
                                        {!activePart && <p className="exam-review-note">Chỉnh điểm của phần này trong Phiếu trả lời.</p>}
                                        {section.kind === 'unknown' && (
                                            <div className="exam-review-pdf-selectors">
                                                <label>
                                                    Loại câu của phần này
                                                    <select value={kindOverride ?? ''} onChange={(event) => changeSectionKind(event.target.value as ReviewablePdfKind)}>
                                                        <option value="" disabled>Chọn loại câu để hiện ô đáp án</option>
                                                        <option value="multiple_choice">Trắc nghiệm</option>
                                                        <option value="true_false">Đúng/Sai</option>
                                                        <option value="short_answer">Trả lời ngắn</option>
                                                    </select>
                                                </label>
                                            </div>
                                        )}
                                        {activePart && activeScore && activeScore.trueFalse && <TeacherReviewTrueFalseScoring
                                            score={activeScore.score} onChange={score => editPartScore(activePart, score)} />}
                                        <TeacherReviewQuestionStrip
                                            questions={section.questions.map((item, index) => {
                                                const draft = drafts[`${sectionIndex}:${index}`]
                                                const reviewed = Boolean(draft && (draft.checked ||
                                                    (draft.answers.length > 0 && draft.answers.every((answer) => answer.trim()))))
                                                return { number: item.number, reviewed }
                                            })}
                                            currentIndex={questionIndex}
                                            onSelect={(index) => {
                                                setQuestionIndex(index)
                                                setJump({ page: section.questions[index].page })
                                            }}
                                        />
                                        <TeacherPdfQuestionCard
                                            key={`${draftKey}:${cardQuestion?.kind ?? question.kind}`}
                                            document={pdf}
                                            question={cardQuestion ?? question}
                                            draft={{
                                                text: drafts[draftKey]?.text ?? question.stem.map((block) => block.text).join(' '),
                                                checked: drafts[draftKey]?.checked ?? false,
                                                answers: worksheetAnswers ?? drafts[draftKey]?.answers ?? [],
                                            }}
                                            next={nextQuestionPosition(foundSections, question)}
                                            onPage={() => setJump({ page: question.page })}
                                            onChange={changeQuestionDraft}
                                        />
                                    </>
                                ) : (
                                    <>
                                        <p className="exam-review-note" role="status">
                                            {result === null ? 'Đang đọc câu hỏi trong PDF…'
                                                : result === 'failed' ? 'Chưa đọc được câu hỏi từ PDF.'
                                                : scanFlag ? scanFlag.message
                                                : 'Chưa tìm được số câu từ PDF.'}
                                        </p>
                                        {result !== null && (
                                            <button className="exam-button" type="button" onClick={openWorksheet}>Khai phiếu thủ công</button>
                                        )}
                                        {result === 'failed' && <button className="exam-button" type="button" onClick={() => {
                                            setResult(null)
                                            setAttempt((previous) => previous + 1)
                                        }}>Thử đọc lại</button>}
                                    </>
                                )}
                            </div>
                        )}
                    </div>
                    <footer className="exam-review-footer" aria-busy={saving}>
                        {mode === 'review' ? (
                            nextQuestion ? (
                                <button className="exam-button exam-primary exam-review-next" type="button" onClick={() => {
                                    setSectionIndex(nextSectionIndex)
                                    setQuestionIndex(nextQuestionIndex)
                                    setJump({ page: nextQuestion.page })
                                    reviewBody.current?.scrollTo({ top: 0 })
                                }}>
                                    <span>Câu tiếp theo</span>
                                    <ChevronRight aria-hidden="true" />
                                </button>
                            ) : question && (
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
