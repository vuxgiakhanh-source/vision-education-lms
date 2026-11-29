import { Check, ChevronLeft, Download, Pencil } from 'lucide-react'
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { MathFormula } from '../../../../../lib/math'
import { questionKindLabel, ReviewPartOptions } from './reviewParts'
import { TeacherReviewQuestionStrip } from './TeacherReviewQuestionStrip'
import { buildDocxPaperQuestion, docxQuestionOptions, type DocxDraft, type DocxQuestionKind } from './docxPaperService'
import { reviewPaperError, saveReviewPaper, type AttachedExamPaper } from './reviewPaperService'
import {
    loadDocxReview, loadDocxReviewImage,
    type DocxReviewBlock, type DocxReviewQuestion, type DocxReviewResult,
} from '../sourceFileService'

const emptyDraft: DocxDraft = { answers: {}, edits: {}, checked: false }

function isDocxQuestionReviewed(question: DocxReviewQuestion, draft?: DocxDraft) {
    if (!draft) return false
    const kind = draft.kind ?? question.kind
    if (!draft.checked && question.flags.some((flag) => flag.code === 'formula_unverified')) return false
    if (kind === 'multiple_choice') return Boolean(draft.answers.choice)
    if (kind === 'short_answer') return Boolean(draft.answers.short?.trim())
    if (kind === 'true_false') {
        const options = docxQuestionOptions(question, kind)
        return options.length > 0 && options.every(([option]) => Boolean(draft.answers[option]))
    }
    return false
}

export function TeacherDocxReview({ url, filename, sourceFileId, open, onBack, onUsePaper }: {
    url: string
    filename: string
    sourceFileId: number
    open: boolean
    onBack: () => void
    onUsePaper: (paper: AttachedExamPaper, otherEdits: boolean) => void
}) {
    const backButton = useRef<HTMLButtonElement>(null)
    const saveRequests = useRef(new Map<number, { fingerprint: string; key: string }>())
    const savedDrafts = useRef<Record<string, DocxDraft>>({})
    const saveInProgress = useRef(false)
    const errorMessage = useRef<HTMLParagraphElement>(null)
    const [result, setResult] = useState<DocxReviewResult | 'failed' | null>(null)
    const [attempt, setAttempt] = useState(0)
    const [partIndex, setPartIndex] = useState(0)
    const [questionIndex, setQuestionIndex] = useState(0)
    const [drafts, setDrafts] = useState<Record<string, DocxDraft>>({})
    const [saving, setSaving] = useState(false)
    const [saveError, setSaveError] = useState('')
    const parts = result && result !== 'failed' ? result.sections.filter((part) => part.questions.length) : []
    const part = parts[partIndex]
    const question = part?.questions[questionIndex]
    const key = `${partIndex}:${questionIndex}`
    const currentExam = part?.exam ?? 1
    const hasMultipleExams = parts.some((item) => (item.exam ?? 1) !== currentExam)

    useEffect(() => { if (open) backButton.current?.focus() }, [open])
    useEffect(() => {
        const controller = new AbortController()
        void loadDocxReview(sourceFileId, controller.signal).then(
            (value) => { if (!controller.signal.aborted) setResult(value) },
            () => { if (!controller.signal.aborted) setResult('failed') },
        )
        return () => controller.abort()
    }, [sourceFileId, attempt])

    async function usePaper(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (!part || saveInProgress.current) return

        const sections = []
        for (const [index, section] of parts.entries()) {
            if ((section.exam ?? 1) !== currentExam) continue
            const questions = []
            for (const [itemIndex, item] of section.questions.entries()) {
                try {
                    questions.push(buildDocxPaperQuestion(item, drafts[`${index}:${itemIndex}`] ?? emptyDraft))
                } catch (error) {
                    if (!(error instanceof Error)) throw error
                    setPartIndex(index)
                    setQuestionIndex(itemIndex)
                    setSaveError(`Câu ${item.number}: ${error.message}`)
                    requestAnimationFrame(() => errorMessage.current?.focus())
                    return
                }
            }
            sections.push({ title: section.title, questions })
        }

        const suffix = hasMultipleExams ? ` · Đề ${currentExam}` : ''
        const title = filename.replace(/\.docx$/i, '').trim().slice(0, 240) + suffix || 'Đề Word'
        const paper = { title, source_file_id: sourceFileId, sections }
        const fingerprint = JSON.stringify(paper)
        const previousRequest = saveRequests.current.get(currentExam)
        const clientKey = previousRequest?.fingerprint === fingerprint ? previousRequest.key : crypto.randomUUID()
        saveRequests.current.set(currentExam, { fingerprint, key: clientKey })
        saveInProgress.current = true
        setSaving(true)
        setSaveError('')
        try {
            const saved = await saveReviewPaper(paper, clientKey)
            for (const [index, item] of parts.entries()) {
                if ((item.exam ?? 1) !== currentExam) continue
                item.questions.forEach((_, i) => {
                    const draftKey = `${index}:${i}`
                    if (drafts[draftKey]) savedDrafts.current[draftKey] = drafts[draftKey]
                })
            }
            const otherEdits = parts.some((item, index) =>
                item.questions.some((_, i) => drafts[`${index}:${i}`] !== savedDrafts.current[`${index}:${i}`]),
            )
            onUsePaper({ id: saved.paper_id, title, sourceFileId, missing: saved.missing.length }, otherEdits)
        } catch (error) {
            setSaveError(reviewPaperError(error))
            requestAnimationFrame(() => errorMessage.current?.focus())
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
                    <div className="exam-review-viewport exam-docx-source" role="region" tabIndex={0} aria-label="Nội dung trích từ Word">
                        <p className="exam-review-note">Nội dung trích từ Word. Tải tệp gốc để xem bố cục và công thức đầy đủ.</p>
                        {open && question && (
                            <article key={key} className="exam-docx-original">
                                <h3>Câu {question.number}</h3>
                                <div><DocxBlocks blocks={question.stem} sourceFileId={sourceFileId} /></div>
                                {Object.entries(question.options).map(([option, blocks]) => (
                                    <div key={option}><strong>{option}. </strong><DocxBlocks blocks={blocks} sourceFileId={sourceFileId} /></div>
                                ))}
                            </article>
                        )}
                    </div>
                </section>
                <section className="exam-card exam-review-pane" aria-labelledby="exam-docx-questions-title">
                    <header className="exam-review-toolbar">
                        <h2 id="exam-docx-questions-title">Đặt đáp án</h2>
                    </header>
                    <div className="exam-review-pdf-parts" inert={saving}>
                        {result === 'failed' && (
                            <>
                                <p role="alert">Chưa đọc được câu hỏi từ tệp Word.</p>
                                <button className="exam-button" type="button" onClick={() => {
                                    setResult(null)
                                    setAttempt((previous) => previous + 1)
                                }}>Thử đọc lại</button>
                            </>
                        )}
                        {result === null && <p role="status">Đang đọc câu hỏi trong Word…</p>}
                        {result && result !== 'failed' && !question && <p role="status">Chưa tìm được câu hỏi trong tệp Word.</p>}
                        {question && (
                            <>
                                <div className="exam-review-pdf-selectors">
                                    <label>
                                        Phần
                                        <select value={partIndex} onChange={(event) => {
                                            setPartIndex(Number(event.target.value))
                                            setQuestionIndex(0)
                                        }}>
                                            <ReviewPartOptions parts={parts} />
                                        </select>
                                    </label>
                                </div>
                                <TeacherReviewQuestionStrip
                                    questions={part.questions.map((item, index) => ({
                                        number: item.number,
                                        reviewed: isDocxQuestionReviewed(item, drafts[`${partIndex}:${index}`]),
                                    }))}
                                    currentIndex={questionIndex}
                                    onSelect={setQuestionIndex}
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
    const contentFor = (id: string, blocks: DocxReviewBlock[]) => draft.edits[id] ?? <DocxBlocks blocks={blocks} sourceFileId={sourceFileId} />
    const setAnswer = (key: string, value: string) => onChange({ ...draft, checked: false, answers: { ...draft.answers, [key]: value } })
    const suggestion = question.answer.status === 'suggested' ? question.answer.value : null

    return (
        <article className="exam-review-pdf-card">
            <header className="exam-review-pdf-card-head">
                <div className="exam-review-pdf-card-title">
                    <h3>Câu {question.number}</h3>
                    <span className="exam-review-badge">{questionKindLabel[kind]}</span>
                    <span className="exam-review-pdf-card-state" data-confirmed={draft.checked || undefined}>{draft.checked ? 'Đã đối chiếu' : 'Cần đối chiếu'}</span>
                </div>
                <button className="exam-button" type="button" aria-expanded={editing} onClick={() => setEditing(!editing)}><Pencil aria-hidden="true" /> {editing ? 'Xong' : 'Sửa'}</button>
            </header>
            {question.kind === 'unknown' && (
                <label className="exam-review-pdf-extracted-label">
                    Loại câu
                    <select value={draft.kind ?? ''} onChange={(event) => onChange({
                        ...draft, kind: (event.target.value || undefined) as DocxQuestionKind | undefined,
                        answers: {}, checked: false,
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
                                ...draft, checked: false, edits: { ...draft.edits, [id]: event.target.value },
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
            <label className="exam-review-pdf-question-checked">
                <input type="checkbox" checked={draft.checked} onChange={(event) => onChange({ ...draft, checked: event.target.checked })} />
                Đã đối chiếu với tệp Word
            </label>
        </article>
    )
}
