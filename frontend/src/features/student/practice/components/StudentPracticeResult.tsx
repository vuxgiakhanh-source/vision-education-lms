'use client'

import { Check, ClipboardCheck, Contrast, Minus, Pencil, RotateCcw, X } from 'lucide-react'
import Link from 'next/link'
import { StudentPhoneTitle } from '../../../../components/layout/student/StudentPhoneTitle'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { ExamAnswerFields } from '../../../../components/exams/ExamAnswerFields'
import { ExamPdf } from '../../../../components/exams/ExamPdf'
import { ExamQuestionText } from '../../../../components/exams/ExamQuestionText'
import { studentExamQuestions } from '../../../../components/exams/studentExamQuestions'
import { compactPaper } from '../../../../components/exams/examPaperClasses'
import * as ui from '../../../../components/exams/studentExamClasses'
import type { ExamAnswer, ExamQuestion } from '../../../../components/exams/examPaperTypes'
import type { LoadExamImage } from '../../../../components/exams/ExamQuestionText'
import { editAnswerKey, loadStudentPracticeImage, loadStudentPracticePdf, practiceError } from '../services/studentPracticeService'
import type { PracticeAttemptState, PracticeResult } from '../types/studentPracticeTypes'

type QuestionResult = PracticeResult['questions'][string]
type QuestionStatus = QuestionResult['status']

const statusColors: Record<QuestionStatus, string> = {
    correct: 'bg-[#dcfce7] text-[#166534]',
    partial: 'bg-[#fef3c7] text-[#8a4b00]',
    wrong: 'bg-[#ffe4e8] text-[#a11d34]',
    blank: 'bg-[#eef2f7] text-[#475569]',
}
const statusBadge = 'inline-flex items-center ms-[.45rem] py-[.15rem] px-[.5rem] rounded-[999px] text-[.78rem] font-extrabold'
const note = 'mb-[.75rem] text-[#536b8d] text-[.9rem]'

/** Ô số câu theo trạng thái chấm; ô đang xem giữ màu trạng thái và thêm viền ngoài. */
function navStatusClass(status: QuestionStatus | undefined, current: boolean) {
    return [
        'relative inline-flex items-center justify-center gap-[.1rem] border cursor-pointer font-extrabold min-h-[2rem] rounded-[.46rem] text-[.8rem]',
        '@max-[46rem]/exam-room:flex-[0_0_2.25rem] @max-[46rem]/exam-room:min-h-[2.25rem]',
        '[&[aria-current][class]]:outline-2 [&[aria-current][class]]:outline-[#075dff] [&[aria-current][class]]:outline-offset-1',
        status ? statusColors[status] : current ? 'bg-(--blue) text-white' : 'bg-[#ebf1fc] text-(--ink)',
        status && !current ? 'border-[#86aefd]' : 'border-transparent',
    ].join(' ')
}

function statusLabel(result: QuestionResult | undefined) {
    if (!result) return 'Chưa có đáp án'
    if (result.status === 'correct') return 'Đúng'
    if (result.status === 'wrong') return 'Sai'
    if (result.status === 'blank') return 'Chưa làm'
    return `Đúng ${result.right}/${result.total} ý`
}

/** Dấu không dựa vào màu cho từng trạng thái: đúng ✓, đúng một phần ◐, sai ✕, chưa làm –. */
function StatusIcon({ result, inBadge = false }: { result: QuestionResult | undefined; inBadge?: boolean }) {
    if (!result) return null
    const Icon = { correct: Check, partial: Contrast, wrong: X, blank: Minus }[result.status]
    return <Icon className={`static flex-none size-[.8rem] fill-none text-current${inBadge ? ' me-[.2rem]' : ''}`} aria-hidden="true" />
}

/** Bút chì cạnh số câu: em sửa đáp án đúng của đề mình tải lên (đáp án trong tệp có thể sai). */
function KeyEditor({ paperId, question, correct, loadImage, onSaved }: {
    paperId: number
    question: ExamQuestion
    correct: ExamAnswer | string[] | undefined
    loadImage: LoadExamImage
    onSaved: () => void
}) {
    const [draft, setDraft] = useState<ExamAnswer | undefined>(Array.isArray(correct) ? correct[0] : correct)
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState('')
    const complete = question.type === 'true_false'
        ? typeof draft === 'object' && Object.keys(draft).length === (question.statements?.length ?? 4)
        : typeof draft === 'string' && draft.trim() !== ''

    async function save() {
        if (!complete || draft === undefined || saving) return
        setSaving(true)
        setError('')
        try {
            await editAnswerKey(paperId, question.id, correct ?? null, draft)
            onSaved()
        } catch (reason) {
            const { detail } = practiceError(reason)
            setError(detail.message || 'Chưa lưu được đáp án. Kiểm tra mạng rồi thử lại.')
            setSaving(false)
        }
    }

    return <div className="mt-3 grid gap-2 rounded-xl border border-dashed border-[#9db8e3] bg-[#f7faff] p-3">
        <p className="font-extrabold text-[#254782]">Đáp án đúng</p>
        <ExamAnswerFields question={question} answer={draft} onAnswer={setDraft} disabled={saving} loadImage={loadImage} />
        {error && <p role="alert" className={ui.error}>{error}</p>}
        <p className={note}>Lưu xong, mọi lần em đã làm đề này được chấm lại theo đáp án mới.</p>
        <button type="button" className={`${ui.primary} justify-self-start`} disabled={!complete || saving} onClick={() => void save()}>
            {saving ? 'Đang lưu…' : 'Lưu đáp án'}
        </button>
    </div>
}

/** Kết quả một lượt luyện: từng câu đúng/sai, bài em làm và đáp án đúng. Bố cục theo màn Xem bài làm của phòng thi. */
export function StudentPracticeResult({ state, retrying, retryError, onRetry, onKeySaved }: {
    state: PracticeAttemptState & { result: PracticeResult }
    retrying: boolean
    retryError: string
    onRetry: () => void
    onKeySaved: () => void
}) {
    const { result, paper, attempt_id: attemptId } = state
    const checked = Object.keys(result.questions).length
    const id = useId()
    const heading = useRef<HTMLHeadingElement>(null)
    const [current, setCurrent] = useState<number>()
    const [editing, setEditing] = useState<string>()
    const entries = studentExamQuestions(paper)
    const loadPdf = useCallback((signal: AbortSignal) => loadStudentPracticePdf(attemptId, signal), [attemptId])
    const loadImage = useCallback((reference: string, signal: AbortSignal) =>
        loadStudentPracticeImage(attemptId, reference, signal), [attemptId])

    useEffect(() => { heading.current?.focus() }, [])

    function openQuestion(index: number) {
        setCurrent(index)
        const target = document.getElementById(`${id}-${index}`)
        target?.focus({ preventScroll: true })
        target?.scrollIntoView({ block: 'start', behavior: 'instant' })
    }

    return (
        <section className={ui.releasedReviewRoom}>
            <StudentPhoneTitle title="Kết quả luyện tập" focus />
            <header className={ui.reviewBanner}>
                <nav className={ui.reviewBannerPath} aria-label="Vị trí trong Tự luyện">
                    <Link href="/student-practice" className={ui.reviewBack}>
                        <span className={ui.reviewBannerIcon} aria-hidden="true"><ClipboardCheck size={17} /></span>
                        Tự luyện
                    </Link>
                    <div className={ui.reviewBannerCurrent} aria-current="page">
                        <span className={ui.reviewBannerSeparator} aria-hidden="true" />
                        <h1 ref={heading} tabIndex={-1}>Kết quả luyện tập</h1>
                    </div>
                </nav>
            </header>
            <div className={ui.reviewToolbar}>
                <div className="flex flex-wrap items-center gap-y-[.4rem] gap-x-[.6rem]">
                    <p className={ui.reviewPaperTitle}>{state.paper_title}</p>
                    {state.late && <span className={`${statusBadge} ${statusColors.partial}`} data-status="partial">Nộp muộn</span>}
                    <p className={ui.reviewScore}>{checked ? <>
                        <span>Câu đúng / câu có đáp án</span><strong>{result.correct_count}/{checked}</strong>
                    </> : <strong>Chưa có đáp án đối chiếu</strong>}</p>
                    {result.statement_total > 0 && <p className={ui.reviewScore}>
                        <span>Ý đúng/sai</span><strong>{result.statement_right}/{result.statement_total}</strong>
                    </p>}
                </div>
                <div className="flex flex-wrap gap-[.45rem] ms-auto">
                    <button type="button" className={ui.primary} disabled={retrying} onClick={onRetry}>
                        <RotateCcw aria-hidden="true" />{retrying ? 'Đang mở…' : 'Làm lại'}
                    </button>
                    <Link href="/student-practice" className={ui.secondary}>Về Tự luyện</Link>
                </div>
            </div>
            {state.status === 'auto_submitted' && <p className={note}>Đã hết giờ, hệ thống chấm theo bài em đã lưu.</p>}
            {state.personal && Object.keys(result.questions).length < state.question_count &&
                <p className={note}>Em có thể bổ sung đáp án cho câu đã làm trong Ngân hàng câu hỏi.</p>}
            {retryError && <p className={ui.error} role="alert">{retryError}</p>}
            <div className={ui.releasedLayout}>
                <nav aria-label="Xem câu trong bài luyện" className={ui.releasedNav}>
                    <h2 className={ui.releasedNavHeading}>Danh sách câu hỏi</h2>
                    <div className={ui.releasedGrid}>
                        {entries.map(({ question, label, shortLabel }, index) => {
                            const item = result.questions[question.id]
                            return <button key={question.id} type="button" className={navStatusClass(item?.status, current === index)} data-status={item?.status}
                                aria-current={current === index ? 'true' : undefined}
                                aria-label={`${label}, ${statusLabel(item)}`} onClick={() => openQuestion(index)}>
                                {shortLabel}<StatusIcon result={item} />
                            </button>
                        })}
                    </div>
                </nav>
                <div className="grid min-w-0 gap-3">
                    {paper.kind === 'pdf' && paper.has_file &&
                        <div className={`${ui.pdf} rounded-xl border border-blue-100 bg-white`}><ExamPdf loadPdf={loadPdf} /></div>}
                    {entries.map(({ question, label }, index) => {
                        const item = result.questions[question.id]
                        const correct = result.correct_answers[question.id]
                        return (
                            <article key={question.id} id={`${id}-${index}`} tabIndex={-1}
                                className={`${ui.releasedQuestion} ${compactPaper} scroll-mt-24 focus-visible:outline-2 focus-visible:outline-blue-600`}>
                                <h2 className={ui.releasedQuestionNumber}>{label}</h2>
                                <span className={`${statusBadge}${item ? ' ' + statusColors[item.status] : ''}`} data-status={item?.status}><StatusIcon result={item} inBadge />{statusLabel(item)}</span>
                                {state.personal && <button type="button" className="ms-1.5 inline-flex size-[1.9rem] items-center justify-center rounded-lg border border-[#d7e3f5] bg-white align-middle text-[#254782] hover:border-[#075dff] hover:text-[#075dff] aria-expanded:border-[#075dff] aria-expanded:text-[#075dff]"
                                    aria-label={`Sửa đáp án ${label}`} title="Sửa đáp án" aria-expanded={editing === question.id}
                                    onClick={() => setEditing(editing === question.id ? undefined : question.id)}>
                                    <Pencil className="size-4" aria-hidden="true" />
                                </button>}
                                {paper.kind === 'structured' && <div className={ui.releasedStem}>
                                    <ExamQuestionText blocks={question.content?.stem} edit={question.content?.edits.stem} loadImage={loadImage} lazyImages />
                                </div>}
                                <ExamAnswerFields question={question} answer={state.answers[question.id]} correct={correct}
                                    shortAnswerMatches={question.type === 'short_answer' && item && item.status !== 'blank' ? item.status === 'correct' : undefined}
                                    disabled onAnswer={() => {}} loadImage={loadImage} lazyImages />
                                {question.type === 'short_answer' && correct !== undefined && <p className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-emerald-800">
                                    Đáp án đúng <strong>{Array.isArray(correct) ? correct.join(' / ') : String(correct)}</strong>
                                </p>}
                                {editing === question.id && <KeyEditor paperId={state.paper_id} question={question} correct={correct}
                                    loadImage={loadImage} onSaved={() => { setEditing(undefined); onKeySaved() }} />}
                            </article>
                        )
                    })}
                </div>
            </div>
        </section>
    )
}
