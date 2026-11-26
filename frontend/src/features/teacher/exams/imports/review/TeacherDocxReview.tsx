import { ChevronLeft, Download, Pencil } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { MathFormula } from '../../../../../lib/math'
import { questionKindLabel, ReviewPartOptions } from './reviewParts'
import { TeacherReviewQuestionStrip } from './TeacherReviewQuestionStrip'
import {
    loadDocxReview, loadDocxReviewImage,
    type DocxReviewBlock, type DocxReviewQuestion, type DocxReviewResult,
} from '../sourceFileService'

type DocxDraft = { answers: Record<string, string>; edits: Record<string, string>; checked: boolean }
const emptyDraft: DocxDraft = { answers: {}, edits: {}, checked: false }

function isDocxQuestionReviewed(question: DocxReviewQuestion, draft?: DocxDraft) {
    if (!draft) return false
    if (draft.checked) return true
    if (question.kind === 'multiple_choice') return Boolean(draft.answers.choice)
    if (question.kind === 'short_answer') return Boolean(draft.answers.short?.trim())
    if (question.kind === 'true_false') {
        const options = Object.keys(question.options)
        return options.length > 0 && options.every((option) => Boolean(draft.answers[option]))
    }
    return false
}

export function TeacherDocxReview({ url, filename, sourceFileId, open, onBack }: {
    url: string
    filename: string
    sourceFileId: number
    open: boolean
    onBack: () => void
}) {
    const backButton = useRef<HTMLButtonElement>(null)
    const [result, setResult] = useState<DocxReviewResult | 'failed' | null>(null)
    const [attempt, setAttempt] = useState(0)
    const [partIndex, setPartIndex] = useState(0)
    const [questionIndex, setQuestionIndex] = useState(0)
    const [drafts, setDrafts] = useState<Record<string, DocxDraft>>({})
    const parts = result && result !== 'failed' ? result.sections.filter((part) => part.questions.length) : []
    const part = parts[partIndex]
    const question = part?.questions[questionIndex]
    const key = `${partIndex}:${questionIndex}`

    useEffect(() => { if (open) backButton.current?.focus() }, [open])
    useEffect(() => {
        const controller = new AbortController()
        void loadDocxReview(sourceFileId, controller.signal).then(
            (value) => { if (!controller.signal.aborted) setResult(value) },
            () => { if (!controller.signal.aborted) setResult('failed') },
        )
        return () => controller.abort()
    }, [sourceFileId, attempt])

    return (
        <section id="exam-review" className="exam-docx-review" aria-labelledby="exam-review-title">
            <h1 id="exam-review-title" className="sr-only">Duyệt đề Word</h1>
            <div className="exam-review-grid">
                <section className="exam-card exam-review-pane" aria-labelledby="exam-docx-source-title">
                    <header className="exam-review-toolbar">
                        <div className="exam-review-source-heading">
                            <button ref={backButton} className="exam-button" type="button" aria-label="Quay lại Tạo kỳ thi" onClick={onBack}>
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
                    <div className="exam-review-pdf-parts">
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
                                    onChange={(draft) => setDrafts((previous) => ({ ...previous, [key]: draft }))} />
                            </>
                        )}
                    </div>
                    <footer className="exam-review-footer">
                        <p className="exam-review-note">Đáp án và nội dung chỉnh sửa chỉ giữ trong trang này.</p>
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
    const options = Object.entries(question.options)
    const fields = [['stem', 'Nội dung câu', question.stem] as const, ...options.map(([option, blocks]) => [option, `Phương án ${option}`, blocks] as const)]
    // Ô sửa: công thức giữ dạng $LaTeX$ để sửa chữ không làm mất công thức (trước đây chỉ ghép phần chữ, phương án
    // toàn công thức thành "A. .").
    const textFor = (id: string, blocks: DocxReviewBlock[]) => draft.edits[id] ?? blocks.map(blockText).join('')
    const contentFor = (id: string, blocks: DocxReviewBlock[]) => draft.edits[id] ?? <DocxBlocks blocks={blocks} sourceFileId={sourceFileId} />
    const setAnswer = (key: string, value: string) => onChange({ ...draft, answers: { ...draft.answers, [key]: value } })
    const suggestion = question.answer.status === 'suggested' ? question.answer.value : null

    return (
        <article className="exam-review-pdf-card">
            <header className="exam-review-pdf-card-head">
                <div className="exam-review-pdf-card-title">
                    <h3>Câu {question.number}</h3>
                    <span className="exam-review-badge">{questionKindLabel[question.kind]}</span>
                    <span className="exam-review-pdf-card-state" data-confirmed={draft.checked || undefined}>{draft.checked ? 'Đã đối chiếu' : 'Cần đối chiếu'}</span>
                </div>
                <button className="exam-button" type="button" aria-expanded={editing} onClick={() => setEditing(!editing)}><Pencil aria-hidden="true" /> {editing ? 'Xong' : 'Sửa'}</button>
            </header>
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
            {question.kind === 'multiple_choice' && (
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
            {question.kind === 'true_false' && (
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
            {question.kind === 'short_answer' && (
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
