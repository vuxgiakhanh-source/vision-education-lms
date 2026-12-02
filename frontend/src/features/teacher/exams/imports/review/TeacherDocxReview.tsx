import { Check, ChevronLeft, Download, Pencil } from 'lucide-react'
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { MathFormula } from '../../../../../lib/math'
import { getPaperScoring, type PaperScoring } from '../../scoring/paperScoringService'
import { questionKindLabel, ReviewPartOptions } from './reviewParts'
import { TeacherReviewQuestionStrip } from './TeacherReviewQuestionStrip'
import { TeacherReviewSectionPoints, TeacherReviewTrueFalseScoring } from './TeacherReviewSectionScoring'
import { buildDocxPaperQuestion, docxQuestionOptions, type DocxDraft, type DocxQuestionKind } from './docxPaperService'
import { buildReviewScoring, reviewPartScore, restoreReviewPartScore, reviewTotalPoints, type ReviewPartScore } from './reviewScoring'
import { getSavedReviewPaper, reviewPaperError, saveReviewPaper, type AttachedExamPaper, type SavedReviewPaper } from './reviewPaperService'
import {
    loadDocxReview, loadDocxReviewImage,
    type DocxReviewBlock, type DocxReviewQuestion, type DocxReviewResult,
} from '../sourceFileService'

const emptyDraft: DocxDraft = { answers: {}, edits: {} }

function docxPartScore(questions: DocxReviewQuestion[], index: number, drafts: Record<string, DocxDraft>, saved?: ReviewPartScore) {
    return reviewPartScore(questions.map((question, questionIndex) => {
        const type = drafts[`${index}:${questionIndex}`]?.kind ?? question.kind
        return { type, statementCount: type === 'true_false' ? docxQuestionOptions(question, type).length : undefined }
    }), saved)
}

function restoreDocxReview(review: DocxReviewResult, paper: SavedReviewPaper) {
    const parts = review.sections.filter(section => section.questions.length)
    const exam = Number(paper.title.match(/ · Đề (\d+)$/)?.[1] ?? 1)
    const matching = parts.flatMap((section, index) => (section.exam ?? 1) === exam ? [{ section, index }] : [])
    if (!matching.length || matching.length !== paper.sections.length) return null

    const drafts: Record<string, DocxDraft> = {}
    for (const [sectionIndex, { section, index }] of matching.entries()) {
        const saved = paper.sections[sectionIndex]
        if (saved.title !== section.title || saved.questions.length !== section.questions.length) return null
        for (const [questionIndex, question] of saved.questions.entries()) {
            if (question.number !== section.questions[questionIndex].number) return null
            const answer = paper.answers[question.id]
            const answers: Record<string, string> = {}
            if (typeof answer === 'string') answers[question.type === 'short_answer' ? 'short' : 'choice'] = answer
            else if (Array.isArray(answer)) answers.short = answer[0] ?? ''
            else if (answer) {
                for (const [label, value] of Object.entries(answer)) answers[label] = value ? 'Đúng' : 'Sai'
            }
            drafts[index + ':' + questionIndex] = { answers, edits: question.content?.edits ?? {}, kind: question.type }
        }
    }
    return { drafts, exam, partIndexes: matching.map(({ index }) => index) }
}

function hasCompleteDocxAnswer(question: DocxReviewQuestion, draft?: DocxDraft) {
    if (!draft) return false
    const kind = draft.kind ?? question.kind
    if (kind === 'multiple_choice') return Boolean(draft.answers.choice)
    if (kind === 'short_answer') return Boolean(draft.answers.short?.trim())
    if (kind === 'true_false') {
        const options = docxQuestionOptions(question, kind)
        return options.length > 0 && options.every(([option]) => Boolean(draft.answers[option]))
    }
    return false
}

export function TeacherDocxReview({ url, file, filename, sourceFileId, savedPaperId, open, onBack, onUsePaper }: {
    url: string
    file: File
    filename: string
    sourceFileId: number
    savedPaperId: number | null
    open: boolean
    onBack: () => void
    onUsePaper: (paper: AttachedExamPaper, otherEdits: boolean) => void
}) {
    const backButton = useRef<HTMLButtonElement>(null)
    const saveRequests = useRef(new Map<number, { fingerprint: string; key: string }>())
    const savedDrafts = useRef<Record<string, DocxDraft>>({})
    const savedPartScores = useRef<Record<number, ReviewPartScore>>({})
    const initialPaperId = useRef(savedPaperId)
    const savedPapers = useRef(new Map<number, AttachedExamPaper>())
    const saveInProgress = useRef(false)
    const errorMessage = useRef<HTMLParagraphElement>(null)
    const [result, setResult] = useState<DocxReviewResult | 'failed' | null>(null)
    const [attempt, setAttempt] = useState(0)
    const [partIndex, setPartIndex] = useState(0)
    const [questionIndex, setQuestionIndex] = useState(0)
    const [visitedQuestions, setVisitedQuestions] = useState<Set<string>>(() => new Set())
    const [drafts, setDrafts] = useState<Record<string, DocxDraft>>({})
    const [partScores, setPartScores] = useState<Record<number, ReviewPartScore>>({})
    const [saving, setSaving] = useState(false)
    const [saveError, setSaveError] = useState('')
    const [loadError, setLoadError] = useState('')
    const parts = result && result !== 'failed' ? result.sections.filter((part) => part.questions.length) : []
    const part = parts[partIndex]
    const question = part?.questions[questionIndex]
    const key = `${partIndex}:${questionIndex}`
    const currentExam = part?.exam ?? 1
    const hasMultipleExams = parts.some((item) => (item.exam ?? 1) !== currentExam)
    const activeScore = part && docxPartScore(part.questions, partIndex, drafts, partScores[partIndex])
    const examParts = parts.flatMap((item, index) => (item.exam ?? 1) === currentExam ? [{ item, index }] : [])
    const totalPoints = reviewTotalPoints(examParts.map(({ item, index }) => docxPartScore(item.questions, index, drafts, partScores[index])))

    function editPartScore(score: ReviewPartScore) {
        setSaveError('')
        setPartScores(previous => ({ ...previous, [partIndex]: score }))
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
            loadDocxReview(sourceFileId, controller.signal),
            getSavedReviewPaper(initialPaperId.current, sourceFileId, controller.signal),
        ]).then(async ([value, paper]) => {
            if (controller.signal.aborted) return
            if (paper) {
                const saved = restoreDocxReview(value, paper)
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
                    setDrafts(saved.drafts)
                    setPartIndex(saved.partIndexes[0])
                    savedPapers.current.set(saved.exam, {
                        id: paper.paper_id, title: paper.title, sourceFileId, missing: paper.missing.length,
                    })
                } else {
                    setSaveError('Không đối chiếu được đề đã lưu với tệp Word hiện tại. Hãy kiểm tra trước khi dùng đề mới.')
                }
            }
            setResult(value)
        }).catch(() => {
            if (controller.signal.aborted) return
            setLoadError(scoringFailed ? 'Chưa tải được thang điểm của đề đã lưu.' : '')
            setResult('failed')
        })
        return () => controller.abort()
    }, [sourceFileId, attempt])

    async function usePaper(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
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
                    selectQuestion(index, itemIndex)
                    showSaveError(`Câu ${item.number}: ${error.message}`)
                    return
                }
            }
            sections.push({ title: section.title, questions })
        }

        const suffix = hasMultipleExams ? ` · Đề ${currentExam}` : ''
        const title = filename.replace(/\.docx$/i, '').trim().slice(0, 240) + suffix || 'Đề Word'
        const paper = { title, source_file_id: sourceFileId, sections }
        let scoring: PaperScoring | undefined
        if (examParts.some(({ index }) => partScores[index])) {
            try {
                scoring = buildReviewScoring(examParts.map(({ item, index }) => docxPartScore(item.questions, index, drafts, partScores[index])))
            } catch (error) {
                if (!(error instanceof Error)) throw error
                showSaveError(error.message)
                return
            }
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
            if (scoring) {
                const storedScores = Object.fromEntries(scoring.sections.map((section, sectionIndex) =>
                    [examParts[sectionIndex].index, restoreReviewPartScore(section)]))
                Object.assign(savedPartScores.current, storedScores)
                setPartScores(previous => ({ ...previous, ...storedScores }))
            }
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
                            <button ref={backButton} className="exam-button" type="button" aria-label="Quay lại Tạo kỳ thi" onClick={onBack} disabled={saving}>
                                <ChevronLeft aria-hidden="true" />
                            </button>
                            <h2 id="exam-docx-source-title">Đề gốc</h2>
                        </div>
                        <a className="exam-button" href={url} download={filename} aria-label="Tải tệp Word gốc"><Download aria-hidden="true" /></a>
                    </header>
                    {open && <DocxFilePreview file={file} url={url} />}
                </section>
                <section className="exam-card exam-review-pane" aria-labelledby="exam-docx-questions-title">
                    <header className="exam-review-toolbar">
                        <div className="exam-review-pdf-heading">
                            <h2 id="exam-docx-questions-title">Đặt đáp án</h2>
                            {totalPoints && <span className="exam-review-pdf-overview">Tổng: {totalPoints} điểm</span>}
                        </div>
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
                        {question && activeScore && (
                            <>
                                <div className="exam-review-pdf-selectors exam-review-scored-selectors">
                                    <label>
                                        Phần
                                        <select value={partIndex} onChange={(event) => selectQuestion(Number(event.target.value), 0)}>
                                            <ReviewPartOptions parts={parts} />
                                        </select>
                                    </label>
                                    <TeacherReviewSectionPoints points={activeScore.score.points}
                                        onChange={points => editPartScore({ ...activeScore.score, points })} />
                                </div>
                                {activeScore.counts.length > 0 && <TeacherReviewTrueFalseScoring
                                    score={activeScore.score} counts={activeScore.counts} onChange={editPartScore} />}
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
                                <DocxQuestionCard key={key} sourceFileId={sourceFileId} question={question} draft={drafts[key] ?? emptyDraft}
                                    onChange={(draft) => {
                                        setSaveError('')
                                        setDrafts((previous) => ({ ...previous, [key]: draft }))
                                    }} />
                            </>
                        )}
                    </div>
                    <footer>
                        {saveError && <p ref={errorMessage} role="alert" tabIndex={-1} className="exam-wizard-error">{saveError}</p>}
                        <form className="exam-review-footer" onSubmit={usePaper} aria-busy={saving}>
                            {question && (
                                <>
                                    <p className="exam-review-note">
                                        {hasMultipleExams ? `Lưu và gắn Đề ${currentExam} vào kỳ thi nháp.` : 'Lưu và gắn đề vào kỳ thi nháp.'}
                                    </p>
                                    <button className="exam-button exam-primary" type="submit" disabled={saving}>
                                        <Check aria-hidden="true" /> {saving ? 'Đang lưu đề…' : 'Dùng đề này'}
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

function DocxFilePreview({ file, url }: { file: File; url: string }) {
    const [preview, setPreview] = useState<{ html: string } | 'failed' | null>(null)
    useEffect(() => {
        let cancelled = false
        async function render() {
            try {
                const { renderAsync } = await import('docx-preview')
                if (cancelled) return
                const container = document.implementation.createHTMLDocument().body
                await renderAsync(file, container, undefined, { useBase64URL: true, renderAltChunks: false })
                container.querySelectorAll('a[href]').forEach((link) => link.removeAttribute('href'))
                if (!cancelled) {
                    setPreview({ html: `<!doctype html><html lang="vi"><head><meta charset="utf-8">
                        <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'">
                        <style>body { margin: 0; }</style></head><body>${container.innerHTML}</body></html>` })
                }
            } catch {
                if (!cancelled) setPreview('failed')
            }
        }
        void render()
        return () => { cancelled = true }
    }, [file])

    return (
        <div className="exam-review-viewport exam-docx-file-preview">
            {preview === null ? <p className="exam-review-source-message" role="status">Đang mở tệp Word…</p>
                : preview === 'failed' ? <p className="exam-review-source-message" role="status">
                    Chưa hiển thị được tệp Word. <a href={url} download>Tải tệp gốc</a> để mở bằng Word.
                </p>
                    : <iframe title="Toàn bộ đề Word" sandbox="allow-same-origin" srcDoc={preview.html}
                        onLoad={(event) => enableDocxZoom(event.currentTarget)} />}
        </div>
    )
}

function enableDocxZoom(frame: HTMLIFrameElement) {
    const doc = frame.contentDocument
    const surface = doc?.scrollingElement
    if (!doc || !surface) return
    // Cho trang cha bắt cử chỉ trong khung. Sandbox vẫn chặn script của tài liệu.
    let scale = 1
    doc.addEventListener('wheel', (event) => {
        if (!event.ctrlKey || !event.cancelable) return
        event.preventDefault()
        const mode = event.deltaMode
        const delta = event.deltaY * (mode === WheelEvent.DOM_DELTA_LINE ? 16 : mode === WheelEvent.DOM_DELTA_PAGE ? frame.clientHeight : 1)
        const nextScale = Math.min(2.5, Math.max(0.65, scale * Math.exp(-delta * 0.003)))
        if (nextScale === scale) return
        const ratio = nextScale / scale
        const left = (surface.scrollLeft + event.clientX) * ratio - event.clientX
        const top = (surface.scrollTop + event.clientY) * ratio - event.clientY
        doc.body.style.zoom = String(nextScale)
        surface.scrollTo(left, top)
        scale = nextScale
    }, { passive: false })
}

function DocxBlocks({ blocks, sourceFileId }: { blocks: DocxReviewBlock[]; sourceFileId: number }) {
    return blocks.map((block, index) => {
        // NFC lần nữa ở trình duyệt: đề gõ bằng "Unicode tổ hợp" mà dữ liệu đến chưa chuẩn hóa thì font serif vẽ
        // dấu rời ("đồ` thị"). Backend đã chuẩn hóa; đây là lớp an toàn cho kết quả cũ hoặc nguồn khác.
        if (block.kind === 'text') return <span key={index}>{block.text.normalize('NFC')}</span>
        // Công thức đã đổi được sang LaTeX thì vẽ bằng KaTeX: rõ hơn ảnh xem trước của MathType và không cần tải ảnh.
        if (block.kind === 'formula' && block.latex) return <MathFormula key={index} latex={block.latex} className="exam-docx-math" />
        if (block.ref && !block.needs_conversion) {
            return <DocxImage key={index} sourceFileId={sourceFileId} reference={block.ref} formula={block.kind === 'formula'} latex={block.latex} />
        }
        return <DocxAssetFallback key={index} latex={block.latex} />
    })
}

function DocxAssetFallback({ latex }: { latex: string }) {
    return latex ? <MathFormula latex={latex} className="exam-docx-math" /> : <span className="exam-docx-asset">[Đối chiếu ảnh hoặc công thức trong Word]</span>
}

function DocxImage({ sourceFileId, reference, formula, latex }: {
    sourceFileId: number
    reference: string
    formula: boolean
    latex: string
}) {
    const [url, setUrl] = useState<string | 'failed' | null>(null)
    useEffect(() => {
        const controller = new AbortController()
        let imageUrl: string | undefined
        void loadDocxReviewImage(sourceFileId, reference, controller.signal).then(
            (image) => {
                if (controller.signal.aborted) return
                imageUrl = URL.createObjectURL(image)
                setUrl(imageUrl)
            },
            () => { if (!controller.signal.aborted) setUrl('failed') },
        )
        return () => {
            controller.abort()
            if (imageUrl) URL.revokeObjectURL(imageUrl)
        }
    }, [sourceFileId, reference])
    if (url === null) return <span className="exam-docx-asset">Đang mở ảnh…</span>
    if (url === 'failed') return <DocxAssetFallback latex={latex} />
    return <img className="exam-docx-inline-image" src={url} alt={formula ? latex || 'Công thức trong tệp Word' : 'Hình trong tệp Word'}
        onError={() => setUrl('failed')} />
}

function blockText(block: DocxReviewBlock): string {
    if (block.kind === 'text') return block.text.normalize('NFC')
    return block.kind === 'formula' && block.latex ? '$' + block.latex + '$' : ''
}

function DocxQuestionCard({ question, draft, onChange, sourceFileId }: {
    sourceFileId: number
    question: DocxReviewQuestion
    draft: DocxDraft
    onChange: (draft: DocxDraft) => void
}) {
    const [editing, setEditing] = useState(false)
    const radioGroup = useId()
    const kind = draft.kind ?? question.kind
    const options = docxQuestionOptions(question, kind)
    const fields = [['stem', 'Nội dung câu', question.stem] as const, ...options.map(([option, blocks]) => [option, `Phương án ${option}`, blocks] as const)]
    // Ô sửa: công thức giữ dạng $LaTeX$ để sửa chữ không làm mất công thức (trước đây chỉ ghép phần chữ, phương án
    // toàn công thức thành "A. .").
    const textFor = (id: string, blocks: DocxReviewBlock[]) => draft.edits[id] ?? blocks.map(blockText).join('')
    const contentFor = (id: string, blocks: DocxReviewBlock[]) => {
        const edit = draft.edits[id]
        if (edit === undefined) return <DocxBlocks blocks={blocks} sourceFileId={sourceFileId} />
        return <>{edit.split(/(\$[^$]+\$)/).map((part, index) =>
            part.startsWith('$') && part.endsWith('$')
                ? <MathFormula key={index} latex={part.slice(1, -1)} className="exam-docx-math" /> : part,
        )}<DocxBlocks blocks={blocks.filter(block => block.kind !== 'text' && !block.latex)} sourceFileId={sourceFileId} /></>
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
                <button className="exam-button" type="button" aria-expanded={editing} onClick={() => setEditing(!editing)}><Pencil aria-hidden="true" /> {editing ? 'Xong' : 'Sửa'}</button>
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
                    {fields.map(([id, label, blocks]) => (
                        <label className="exam-review-pdf-extracted-label" key={id}>
                            {label}
                            <textarea value={textFor(id, blocks)} onChange={(event) => onChange({
                                ...draft, edits: { ...draft.edits, [id]: event.target.value },
                            })} />
                        </label>
                    ))}
                </div>
            ) : <p className="exam-review-pdf-card-copy">{question.stem.length || draft.edits.stem ? contentFor('stem', question.stem) : 'Xem nội dung trích từ Word.'}</p>}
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
