'use client'

import { Check, ChevronLeft, ChevronRight, ExternalLink, Plus, Save } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { TeacherPdfPages, usePdfDocument } from './TeacherPdfPages'
import { TeacherPdfQuestionCard, type PdfQuestionDraft } from './TeacherPdfQuestionCard'
import { TeacherPdfWorksheetPart, type WorksheetQuestionKind } from './TeacherPdfWorksheet'
import { TeacherReviewQuestionStrip } from './TeacherReviewQuestionStrip'
import { ReviewPartOptions } from './reviewParts'
import { loadPdfReview, type PdfQuestionKind, type PdfReviewResult } from '../sourceFileService'

type WorksheetPart = { id: number; count: number; kind?: WorksheetQuestionKind; answers?: string[][] }
type ReviewablePdfKind = Exclude<PdfQuestionKind, 'unknown'>

export function TeacherPdfReview({ pdfUrl, sourceFileId, open, onBack }: {
    pdfUrl: string
    sourceFileId: number
    open: boolean
    onBack: () => void
}) {
    const backButton = useRef<HTMLButtonElement>(null)
    const nextPartId = useRef(1)
    const worksheet = useRef<HTMLDivElement>(null)
    const reviewBody = useRef<HTMLDivElement>(null)
    const questionStrip = useRef<HTMLElement>(null)
    const [mode, setMode] = useState<'review' | 'worksheet'>('review')
    const [parts, setParts] = useState<WorksheetPart[]>([{ id: 0, count: 0 }])
    const [result, setResult] = useState<PdfReviewResult | 'failed' | null>(null)
    const [attempt, setAttempt] = useState(0)
    const [sectionIndex, setSectionIndex] = useState(0)
    const [questionIndex, setQuestionIndex] = useState(0)
    const [sectionKindOverrides, setSectionKindOverrides] = useState<Partial<Record<string, ReviewablePdfKind>>>({})
    const [drafts, setDrafts] = useState<Record<string, PdfQuestionDraft>>({})
    const [jump, setJump] = useState<{ page: number } | null>(null)
    const pdf = usePdfDocument(pdfUrl)
    const questionCount = parts.reduce((total, part) => total + part.count, 0)
    const foundSections = result && result !== 'failed' ? result.sections : []
    // Mọi phần có câu của mọi đề trong tệp; bộ đọc ghi phần thuộc đề nào (exam), ô chọn phần gom theo đề.
    const sections = foundSections.filter((item) => item.questions.length > 0)
    const section = sections[sectionIndex]
    const originalQuestion = section?.questions[questionIndex]
    const sectionKey = String(sectionIndex)
    // "Dùng gợi ý" chỉ lập phiếu cho đề đang xem, không gộp các đề trong cùng tệp.
    const examSections = sections.flatMap((item, index) => (item.exam ?? 1) === (section?.exam ?? 1) ? [{ item, index }] : [])
    const scanFlag = result && result !== 'failed'
        ? result.flags.find((flag) => flag.code === 'no_text_layer' || flag.code === 'mostly_scanned')
        : undefined
    const kindOverride = sectionKindOverrides[sectionKey]
    const question = originalQuestion && kindOverride ? { ...originalQuestion, kind: kindOverride } : originalQuestion
    const nextSectionIndex = section?.questions[questionIndex + 1] ? sectionIndex : sectionIndex + 1
    const nextQuestionIndex = nextSectionIndex === sectionIndex ? questionIndex + 1 : 0
    const nextQuestion = question && sections[nextSectionIndex]?.questions[nextQuestionIndex]
    const draftKey = `${sectionKey}:${questionIndex}`
    const sectionKind = (index: number) => sectionKindOverrides[String(index)] ?? sections[index].kind
    const canApply = examSections.length > 0
        && examSections.every(({ item, index }) => sectionKind(index) !== 'unknown' && item.questions.length <= 200)

    useEffect(() => { if (open) backButton.current?.focus() }, [open])
    useEffect(() => {
        if (!open || mode !== 'review') return
        const strip = questionStrip.current
        const active = strip?.querySelector('[aria-current="true"]')
        if (!strip || !active) return
        const viewport = strip.getBoundingClientRect()
        const button = active.getBoundingClientRect()
        if (button.left < viewport.left) strip.scrollLeft += button.left - viewport.left
        if (button.right > viewport.right) strip.scrollLeft += button.right - viewport.right
    }, [open, mode, sectionIndex, questionIndex])
    useEffect(() => {
        const controller = new AbortController()
        void loadPdfReview(sourceFileId, controller.signal).then(
            (value) => { if (!controller.signal.aborted) setResult(value) },
            () => { if (!controller.signal.aborted) setResult('failed') },
        )
        return () => controller.abort()
    }, [attempt, sourceFileId])

    function openWorksheet() {
        setMode('worksheet')
        requestAnimationFrame(() => worksheet.current?.querySelector('input')?.focus())
    }

    function applySuggestions() {
        if (!canApply) return
        if (questionCount > 0 && !window.confirm('Thay các phần và đáp án trong phiếu bằng gợi ý từ PDF?')) return
        const suggested: WorksheetPart[] = examSections.flatMap(({ item, index: partIndex }) => {
            const kind = sectionKind(partIndex)
            if (kind === 'unknown') return []
            return [{
                id: nextPartId.current++,
                kind,
                count: item.questions.length,
                answers: item.questions.map((_, index) => drafts[`${partIndex}:${index}`]?.answers ?? []),
            }]
        })
        setParts(suggested)
        openWorksheet()
    }

    function changeSectionKind(kind: ReviewablePdfKind) {
        const keyPrefix = `${sectionKey}:`
        const draftsInSection = Object.entries(drafts).filter(([key]) => key.startsWith(keyPrefix))
        if (draftsInSection.some(([, draft]) => draft.answers.some((answer) => answer.trim()))
            && !window.confirm('Đổi loại câu sẽ xóa đáp án đã nhập ở phần này. Tiếp tục?')) return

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
        const id = nextPartId.current++
        setParts((previous) => [...previous, { id, count: 0 }])
        requestAnimationFrame(() => worksheet.current?.lastElementChild?.querySelector('select')?.focus())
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
                                aria-label="Quay lại Tạo kỳ thi"
                                title="Quay lại Tạo kỳ thi"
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
                    <header className="exam-review-toolbar">
                        <div className="exam-review-pdf-heading">
                            <h2 id="exam-review-questions-title">Cấu trúc và đáp án</h2>
                            {mode === 'worksheet' && <span className="exam-review-pdf-overview">{parts.length} phần · {questionCount} câu</span>}
                        </div>
                        {mode === 'worksheet' && (
                            <button className="exam-button" id="exam-review-add-part" type="button" onClick={addPart}>
                                <Plus aria-hidden="true" /> Thêm phần
                            </button>
                        )}
                        <div className="exam-review-pdf-views" role="group" aria-label="Cách duyệt đề PDF">
                            <button className="exam-button" type="button" aria-pressed={mode === 'review'} onClick={() => setMode('review')}>Duyệt câu</button>
                            <button className="exam-button" type="button" aria-pressed={mode === 'worksheet'} onClick={() => setMode('worksheet')}>Phiếu trả lời</button>
                        </div>
                    </header>
                    <div className="exam-review-pdf-parts" ref={reviewBody}>
                        <div className="exam-review-pdf-worksheet" ref={worksheet} hidden={mode !== 'worksheet'}>
                            {parts.map(({ id, kind, answers }, index) => (
                                <TeacherPdfWorksheetPart
                                    key={id}
                                    index={index}
                                    initialKind={kind}
                                    initialAnswers={answers}
                                    onCount={(count) => setParts((previous) => previous.map((part) => part.id === id ? { ...part, count } : part))}
                                    onRemove={parts.length > 1 ? () => setParts((previous) => previous.filter((part) => part.id !== id)) : undefined}
                                />
                            ))}
                        </div>
                        {mode === 'review' && (
                            <div className="exam-review-pdf-suggestions">
                                {question ? (
                                    <>
                                        {scanFlag && <p className="exam-review-note" role="alert">{scanFlag.message}</p>}
                                        <div className="exam-review-pdf-selectors">
                                            <label>
                                                Phần
                                                <select value={sectionIndex} onChange={(event) => {
                                                    const index = Number(event.target.value)
                                                    setSectionIndex(index)
                                                    setQuestionIndex(0)
                                                    setJump({ page: sections[index].questions[0].page })
                                                }}>
                                                    <ReviewPartOptions parts={sections} kindOf={sectionKind} />
                                                </select>
                                            </label>
                                        </div>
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
                                        <TeacherReviewQuestionStrip
                                            questions={section.questions.map((item, index) => {
                                                const draft = drafts[`${sectionIndex}:${index}`]
                                                const reviewed = Boolean(draft && (draft.checked ||
                                                    (draft.answers.length > 0 && draft.answers.every((answer) => answer.trim()))))
                                                return { number: item.number, reviewed }
                                            })}
                                            currentIndex={questionIndex}
                                            stripRef={questionStrip}
                                            onSelect={(index) => {
                                                setQuestionIndex(index)
                                                setJump({ page: section.questions[index].page })
                                            }}
                                        />
                                        <TeacherPdfQuestionCard
                                            key={`${draftKey}:${question.kind}`}
                                            document={pdf}
                                            question={question}
                                            draft={drafts[draftKey] ?? { text: question.stem.map((block) => block.text).join(' '), answers: [], checked: false }}
                                            nextTop={foundSections.flatMap((item) => item.questions)
                                                .filter((item) => item.page === question.page && item.top > question.top)
                                                .reduce<number | undefined>((nearest, item) => nearest === undefined ? item.top : Math.min(nearest, item.top), undefined)}
                                            onPage={() => setJump({ page: question.page })}
                                            onChange={(draft) => setDrafts((previous) => ({ ...previous, [draftKey]: draft }))}
                                        />
                                        {!canApply && question.kind !== 'unknown' && <p className="exam-review-note">Có phần chưa xác định được cấu trúc. Cô có thể khai phiếu thủ công.</p>}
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
                    <footer className="exam-review-footer">
                        {mode === 'worksheet' && <span className="exam-review-note">Phiếu hiện chỉ giữ trong trang này.</span>}
                        <button className="exam-button" type="button" disabled><Save aria-hidden="true" /> Lưu nháp</button>
                        {mode === 'review' ? (
                            <button className="exam-button exam-primary exam-review-next" type="button" disabled={!nextQuestion} onClick={() => {
                                if (!nextQuestion) return
                                setSectionIndex(nextSectionIndex)
                                setQuestionIndex(nextQuestionIndex)
                                setJump({ page: nextQuestion.page })
                                reviewBody.current?.scrollTo({ top: 0 })
                            }}>
                                <span>Câu tiếp theo</span>
                                <ChevronRight aria-hidden="true" />
                            </button>
                        ) : (
                            <>
                                <button className="exam-button" type="button" disabled={!canApply} onClick={applySuggestions}>Dùng gợi ý</button>
                                <button className="exam-button exam-primary" type="button" disabled><Check aria-hidden="true" /> Dùng đề này</button>
                            </>
                        )}
                    </footer>
                </section>
            </div>
        </section>
    )
}
