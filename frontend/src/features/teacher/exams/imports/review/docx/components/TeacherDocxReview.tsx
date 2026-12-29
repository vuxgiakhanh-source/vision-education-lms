import { summaryArrow } from '../../../../../../../components/selectArrowClasses'
import { Check, ChevronLeft, ChevronRight, Download } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { getPaperScoring, type PaperScoring } from '../../../../scoring/services/paperScoringService'
import { TeacherReviewPartOptions } from '../../components/TeacherReviewPartOptions'
import { ExamQuestionStrip } from '../../../../../../../components/exams/ExamQuestionStrip'
import { TeacherReviewSectionPoints, TeacherReviewTrueFalseScoring } from '../../components/TeacherReviewSectionScoring'
import {
    buildDocxPaperQuestion, docxPartScore, emptyDraft, hasCompleteDocxAnswer, publishedDocxAnswers, publishedDocxReview,
    restoreDocxReview, suggestedDocxDrafts, type DocxDraft,
} from '../docxPaper'
import { buildReviewScoring, restoreReviewPartScore, reviewTotalPoints, type ReviewPartScore } from '../../reviewScoring'
import type { ExamAnswers } from '../../services/reviewPaperService'
import { TeacherAnswerConfirmation } from '../../components/TeacherAnswerConfirmation'
import { getSavedReviewPaper, type AttachedExamPaper } from '../../services/reviewPaperService'
import { useReviewSave } from '../../useReviewSave'
import { TeacherDocxAnswerSheet } from './TeacherDocxAnswerSheet'
import { useTeacherFolders } from '../../../../../materials/components/TeacherFolders'
import { TeacherReviewQuestionTags } from '../../components/TeacherReviewQuestionTags'
import type { QuestionClassification, QuestionLevel } from '../../services/reviewPaperService'
import { TeacherDocxQuestionCard } from './TeacherDocxQuestionCard'
import { TeacherDocxSourcePreview } from './TeacherDocxSourcePreview'
import { loadDocxReview, type DocxReviewResult } from '../../../../../../../components/exams/examSourceService'

const levelCodes: Record<string, QuestionLevel> = {
    '1': 'Nhận biết', '2': 'Thông hiểu', '3': 'Vận dụng', '4': 'Vận dụng cao',
}

/**
 * Duyệt đề Word: xem đề gốc, đặt đáp án và điểm từng phần rồi lưu thành đề. Tệp có nhiều đề thì lưu từng đề.
 * Khi không có `onUsePaper` (đề đã phát hành) chỉ cho sửa đáp án và chấm lại.
 */
export function TeacherDocxReview({ practice = false, bankOnly = false, url, file, filename, sourceFileId, examAnswers, savedPaperId, open, onBack, onUsePaper, shuffleQuestions }: {
    url: string
    file: File
    bankOnly?: boolean
    practice?: boolean
    filename: string
    sourceFileId: number
    examAnswers?: ExamAnswers
    savedPaperId: number | null
    open: boolean
    onBack: () => void
    onUsePaper?: (paper: AttachedExamPaper, otherEdits: boolean) => void
    // Lựa chọn đảo câu của kỳ thi nháp; không truyền (đề đã phát hành) thì không hiện.
    shuffleQuestions?: boolean | null
}) {
    const published = !onUsePaper
    const backButton = useRef<HTMLButtonElement>(null)
    const savedDrafts = useRef<Record<string, DocxDraft>>({})
    // Bản nháp tự điền từ gợi ý của bộ đọc. Câu còn giữ đúng bản này (cô chưa sửa) hiện nhãn Tự điền.
    const [suggestedDrafts, setSuggestedDrafts] = useState<Record<string, DocxDraft>>({})
    const savedPartScores = useRef<Record<number, ReviewPartScore>>({})
    const initialPaperId = useRef(savedPaperId)
    const savedPapers = useRef(new Map<number, AttachedExamPaper>())
    // Đề đã phát hành đang sửa đáp án: mã câu và phiên bản để gửi đúng đề.
    const {
        confirmation, publishedPaper, saveInProgress, errorMessage, saving, saveError, setSaveError, savedMessage,
        setSavedMessage, showSaveError, savePublishedAnswers, saveDraft,
    } = useReviewSave(bankOnly, examAnswers?.exam_id)
    const [result, setResult] = useState<DocxReviewResult | 'failed' | null>(null)
    const [attempt, setAttempt] = useState(0)
    // Từng câu: xem nội dung và đặt đáp án từng câu. Phiếu: điền nhanh mọi câu của đề đang chọn.
    const [mode, setMode] = useState<'question' | 'sheet'>('question')
    const [partIndex, setPartIndex] = useState(0)
    const [questionIndex, setQuestionIndex] = useState(0)
    const [visitedQuestions, setVisitedQuestions] = useState<Set<string>>(() => new Set())
    const folders = useTeacherFolders('questions', 0, open && !practice && !published)
    const [tags, setTags] = useState<Record<string, QuestionClassification | undefined>>({})
    const savedTags = useRef<typeof tags>({})
    const [levels, setLevels] = useState<Record<string, QuestionLevel | undefined>>({})
    const savedLevels = useRef<typeof levels>({})
    const [drafts, setDrafts] = useState<Record<string, DocxDraft>>({})
    const [partScores, setPartScores] = useState<Record<number, ReviewPartScore>>({})
    const [loadError, setLoadError] = useState('')
    const parts = result && result !== 'failed' ? result.sections.filter((part) => part.questions.length) : []
    const part = parts[partIndex]
    const question = part?.questions[questionIndex]
    const key = `${partIndex}:${questionIndex}`
    const currentExam = part?.exam ?? 1
    const hasMultipleExams = parts.some((item) => (item.exam ?? 1) !== currentExam)
    const activeScore = part && docxPartScore(part.questions, partIndex, drafts, partScores[partIndex])
    const examParts = parts.flatMap((item, index) => (item.exam ?? 1) === currentExam ? [{ item, index }] : [])
    const examSteps = examParts.flatMap(({ item, index }) => item.questions.map((_, i) => ({ part: index, question: i })))
    const currentStep = examSteps.findIndex(step => step.part === partIndex && step.question === questionIndex)
    const scoreOf = (index: number) => docxPartScore(parts[index].questions, index, drafts, partScores[index])
    const totalPoints = reviewTotalPoints(examParts.map(({ index }) => scoreOf(index)))
    const examQuestionCount = examParts.reduce((count, { item }) => count + item.questions.length, 0)
    const examAnsweredCount = examParts.reduce((count, { item, index }) => count + item.questions.filter((entry, questionIndex) =>
        hasCompleteDocxAnswer(entry, drafts[`${index}:${questionIndex}`])).length, 0)
    const exams = [...new Set(parts.map(item => item.exam ?? 1))]
    // Tệp có dấu đáp án hoặc lời giải (kể cả lời giải tự luận): nếu học sinh xem nguyên trang sẽ thấy hết.
    const fileHasAnswers = parts.some(item => item.questions.some(entry => entry.has_solution || entry.answer.status !== 'missing'))
    const isAutoFilled = (draftKey: string) => drafts[draftKey] !== undefined && drafts[draftKey] === suggestedDrafts[draftKey]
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

    function classification(entry: (typeof parts)[number]['questions'][number], questionKey: string) {
        const imported = entry.import_tags
        const fromSaved = Object.hasOwn(tags, questionKey)
        const requestedKnowledge = fromSaved ? tags[questionKey]?.knowledge_id : imported?.knowledge
        const requestedType = fromSaved ? tags[questionKey]?.type_id : imported?.type
        const known = folders.options.find(node => node.id === requestedKnowledge && node.kind === 'folder' && node.depth === 2)
        const type = folders.options.find(node => node.id === requestedType && node.kind === 'type' && node.parent === known?.id)
        const level = Object.hasOwn(levels, questionKey) ? levels[questionKey]
            : imported?.level && Object.hasOwn(levelCodes, imported.level) ? levelCodes[imported.level] : undefined
        const issues: string[] = []
        if (entry.flags.some(flag => flag.code === 'invalid_import_tag') && !known && !level) {
            issues.push('Thẻ LMS sai cú pháp.')
        }
        if (!known) {
            issues.push(requestedKnowledge && requestedKnowledge !== '-'
                ? 'Mã bài không có trong cây kiến thức.' : 'Thiếu mã bài.')
        }
        if (requestedType && requestedType !== '-' && !type) issues.push('Mã dạng sai hoặc không thuộc bài.')
        if (known && !type && (!requestedType || requestedType === '-') &&
            folders.options.some(node => node.kind === 'type' && node.parent === known.id)) issues.push('Chưa chọn dạng bài.')
        if (!level) issues.push(imported?.level && imported.level !== '-' && !Object.hasOwn(levelCodes, imported.level)
            ? 'Mã mức độ không hợp lệ.' : 'Thiếu mức độ.')
        const tag = known ? { knowledge_id: known.id, type_id: type?.id ?? null } : undefined
        return { tag, level, issues }
    }

    const activeClassification = question && classification(question, key)
    const needsClassification = folders.ready ? examParts.flatMap(({ item, index }) =>
        item.questions.flatMap((entry, questionIndex) => {
            const { issues } = classification(entry, `${index}:${questionIndex}`)
            return issues.length ? [{ partIndex: index, questionIndex, label: item.title, number: entry.number, issues }] : []
        }),
    ) : []

    function hasPartEdits(item: typeof parts[number], index: number) {
        return JSON.stringify(partScores[index]) !== JSON.stringify(savedPartScores.current[index]) || item.questions.some((_, questionIndex) =>
            drafts[`${index}:${questionIndex}`] !== savedDrafts.current[`${index}:${questionIndex}`]
            || tags[`${index}:${questionIndex}`] !== savedTags.current[`${index}:${questionIndex}`]
            || levels[`${index}:${questionIndex}`] !== savedLevels.current[`${index}:${questionIndex}`])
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
            getSavedReviewPaper(initialPaperId.current, sourceFileId, controller.signal, examAnswers),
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
                    const response = examAnswers
                        ? (examAnswers.exam_scale ? { custom: true as const, scoring: examAnswers.exam_scale } : { custom: false as const })
                        : await getPaperScoring(paper.paper_id, controller.signal).catch((error: unknown) => {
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
                    const restoredTags: typeof tags = {}
                    const restoredLevels: typeof levels = {}
                    saved.partIndexes.forEach((partIndex, index) => {
                        paper.sections[index]?.questions.forEach((question, qIndex) => {
                            restoredTags[`${partIndex}:${qIndex}`] = paper.question_classification?.[question.id]
                            restoredLevels[`${partIndex}:${qIndex}`] = paper.question_levels?.[question.id]
                        })
                    })
                    savedTags.current = restoredTags
                    setTags(restoredTags)
                    savedLevels.current = restoredLevels
                    setLevels(restoredLevels)
                    savedDrafts.current = saved.drafts
                    if (published) publishedPaper.current = paper
                    setDrafts(saved.drafts)
                    setPartIndex(saved.partIndexes[0])
                    if (saved.droppedAssets.length) {
                        setSaveError(`Câu ${saved.droppedAssets.join(', ')}: nội dung đã sửa có hình, bảng hoặc công thức không còn trong tệp Word hiện tại. Hãy kiểm tra lại các câu này.`)
                    }
                    // Đề lưu theo thang cũ không dùng lại được: bấm "Dùng đề này" sẽ tạo đề mới với thang theo quy tắc hiện tại.
                    if (response.custom) {
                        savedPapers.current.set(saved.exam, {
                            id: paper.paper_id, title: paper.title, sourceFileId, missing: paper.missing.length, isWord: true,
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
                setSuggestedDrafts(suggested)
                setDrafts(previous => ({ ...suggested, ...previous }))
            }
            setResult(value)
        }).catch(() => {
            if (controller.signal.aborted) return
            setLoadError(scoringFailed ? 'Chưa tải được thang điểm của đề đã lưu.' : '')
            setResult('failed')
        })
        return () => controller.abort()
    }, [sourceFileId, attempt, published, publishedPaper, setSaveError, examAnswers])

    async function usePaper(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (published) {
            await savePublishedAnswers(paper => publishedDocxAnswers(paper, drafts))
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
        const question_classification: Record<string, QuestionClassification> = {}
        const question_levels: Record<string, QuestionLevel> = {}
        examParts.forEach(({ item, index }, sectionIndex) => {
            item.questions.forEach((entry, questionIndex) => {
                const { tag, level } = classification(entry, `${index}:${questionIndex}`)
                const id = `${sectionIndex + 1}.${questionIndex + 1}`
                if (tag) question_classification[id] = tag
                if (level) question_levels[id] = level
            })
        })
        const paper = { title, source_file_id: sourceFileId, sections, question_classification, question_levels }
        // Luôn gửi thang theo quy tắc mới, kể cả khi cô chưa sửa điểm hay công tắc (dùng điểm phần gợi ý).
        let scoring: PaperScoring
        try {
            scoring = buildReviewScoring(examParts.map(({ index }) => scoreOf(index)))
        } catch (error) {
            if (!(error instanceof Error)) throw error
            showSaveError(error.message)
            return
        }
        await saveDraft(currentExam, paper, scoring, saved => {
            const storedScores = Object.fromEntries(scoring.sections.map((section, sectionIndex) =>
                [examParts[sectionIndex].index, restoreReviewPartScore(section)]))
            Object.assign(savedPartScores.current, storedScores)
            setPartScores(previous => ({ ...previous, ...storedScores }))
            for (const { item, index } of examParts) {
                item.questions.forEach((_, i) => {
                    const draftKey = `${index}:${i}`
                    savedTags.current[draftKey] = tags[draftKey]
                    savedLevels.current[draftKey] = levels[draftKey]
                    if (drafts[draftKey]) savedDrafts.current[draftKey] = drafts[draftKey]
                })
            }
            const otherEdits = parts.some((item, index) => (item.exam ?? 1) !== currentExam && hasPartEdits(item, index))
            const attached = { id: saved.paper_id, title, sourceFileId, missing: saved.missing.length, isWord: true }
            savedPapers.current.set(currentExam, attached)
            onUsePaper(attached, otherEdits)
        })
    }

    return (
        <section id="exam-review" className="exam-docx-review" aria-labelledby="exam-review-title">
            <h1 id="exam-review-title" className="sr-only">Duyệt đề Word</h1>
            <div className="exam-review-grid">
                <section className="exam-card exam-review-pane" aria-labelledby="exam-docx-source-title">
                    <header className="exam-review-toolbar">
                        <div className="exam-review-source-heading">
                            <button ref={backButton} className="exam-button" type="button" aria-label={published ? 'Quay lại Cài đặt kỳ thi' : (practice || bankOnly) ? 'Quay lại tải đề' : 'Quay lại Tạo kỳ thi'} onClick={onBack} disabled={saving}>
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
                                            <TeacherReviewPartOptions parts={parts} />
                                        </select>
                                    </label>
                                    <TeacherReviewSectionPoints points={activeScore.score.points}
                                        onChange={published ? undefined : points => editPartScore({ ...activeScore.score, points })} />
                                </div>
                                {activeScore.trueFalse && <TeacherReviewTrueFalseScoring
                                    score={activeScore.score} onChange={published ? undefined : editPartScore} />}
                                <ExamQuestionStrip
                                    questions={part.questions.map((item, index) => ({
                                        number: item.number,
                                        reviewed: hasCompleteDocxAnswer(item, drafts[`${partIndex}:${index}`]),
                                        visited: visitedQuestions.has(`${partIndex}:${index}`),
                                    }))}
                                    currentIndex={questionIndex}
                                    onSelect={(index) => selectQuestion(partIndex, index)}
                                    completedLabel="Đã có đáp án"
                                    warnings={part.flags?.map(flag => flag.message)}
                                />
                                <TeacherDocxQuestionCard key={key} sourceFileId={sourceFileId} question={question} draft={drafts[key] ?? emptyDraft}
                                    contentLocked={published}
                                    tags={!practice && !published && activeClassification && <TeacherReviewQuestionTags number={question.number}
                                        folders={folders} value={activeClassification.tag}
                                        onChange={value => setTags(current => ({ ...current, [key]: value }))}
                                        level={activeClassification.level} onLevel={level => setLevels(current => ({ ...current, [key]: level }))} />}
                                    onChange={(draft) => editDraft(key, draft)} />
                                <nav aria-label="Chuyển câu" className="flex justify-between gap-2">
                                    {([[-1, 'Câu trước'], [1, 'Câu tiếp theo']] as const).map(([step, label]) => <button key={step}
                                        className="exam-button" type="button" disabled={!examSteps[currentStep + step]} onClick={event => {
                                            const target = examSteps[currentStep + step]
                                            selectQuestion(target.part, target.question)
                                            event.currentTarget.closest('.exam-review-pdf-parts')?.scrollTo({ top: 0 })
                                        }}>
                                        {step < 0 && <ChevronLeft aria-hidden="true" />}{label}{step > 0 && <ChevronRight aria-hidden="true" />}
                                    </button>)}
                                </nav>
                                {!practice && !published && activeClassification && <>
                                    {!folders.ready && <p className="exam-review-note">Đang tải cây kiến thức để đối chiếu mã Word.</p>}
                                    {!!needsClassification.length && <details className="exam-review-tag-check">
                                        <summary className={summaryArrow}>{needsClassification.length} câu cần rà nhãn</summary>
                                        <ul>{needsClassification.map(issue => <li key={issue.partIndex + ':' + issue.questionIndex}>
                                            <button className="exam-button" type="button" onClick={event => {
                                                selectQuestion(issue.partIndex, issue.questionIndex)
                                                event.currentTarget.closest('.exam-review-pdf-parts')?.scrollTo({ top: 0 })
                                            }}>
                                                {issue.label} · Câu {issue.number}
                                            </button>
                                            <span>{issue.issues.join(' ')}</span>
                                        </li>)}</ul>
                                    </details>}
                                </>}
                            </>
                        )}
                        {shuffleQuestions === false && fileHasAnswers && <p className="exam-review-note exam-docx-answers-warning">
                            Tệp có sẵn đáp án hoặc lời giải. Để bật chế độ Cả trang cho học sinh, hãy tải bản đề sạch.
                        </p>}
                    </div>
                    <footer>
                        {confirmation && <TeacherAnswerConfirmation {...confirmation} />}
                        {saveError && <p ref={errorMessage} role="alert" tabIndex={-1} className="exam-wizard-error">{saveError}</p>}
                        {savedMessage && <p role="status" className="exam-review-note">{savedMessage}</p>}
                        <form className="exam-review-footer" onSubmit={usePaper} aria-busy={saving}>
                            {question && (
                                <>
                                    {!savedMessage && <p className="exam-review-note">
                                        {bankOnly ? 'Sau khi lưu, đề chỉ hiển thị cho giáo viên.' : practice ? 'Lưu đề vào kho tự luyện của em.' : published ? 'Chỉ chấm lại các bài đã nộp trong kỳ thi này.'
                                            : hasMultipleExams ? `Lưu và gắn Đề ${currentExam} vào kỳ thi nháp.` : 'Lưu và gắn đề vào kỳ thi nháp.'}
                                    </p>}
                                    <button className="exam-button exam-primary" type="submit" disabled={saving}>
                                        <Check aria-hidden="true" /> {saving ? 'Đang lưu đề…' : published ? 'Lưu thay đổi' : bankOnly ? 'Lưu vào Kho đề' : practice ? 'Lưu đề' : 'Dùng đề này'}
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
