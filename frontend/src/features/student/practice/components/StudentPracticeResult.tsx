'use client'

import { Check, ClipboardCheck, Contrast, Minus, RotateCcw, X } from 'lucide-react'
import Link from 'next/link'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { ExamAnswerFields } from '../../../../components/exams/ExamAnswerFields'
import { ExamPdf } from '../../../../components/exams/ExamPdf'
import { ExamQuestionText } from '../../../../components/exams/ExamQuestionText'
import { studentExamQuestions } from '../../../../components/exams/studentExamQuestions'
import paperStyles from '../../../../components/exams/ExamPaper.module.css'
import styles from '../../../../components/exams/StudentExamAttempt.module.css'
import { loadStudentPracticeImage, loadStudentPracticePdf } from '../services/studentPracticeService'
import type { PracticeAttemptState, PracticeResult } from '../types/studentPracticeTypes'
import practiceStyles from './StudentPracticeRoom.module.css'

type QuestionResult = PracticeResult['questions'][string]

function statusLabel(result: QuestionResult | undefined) {
    if (!result) return 'Chưa có đáp án'
    if (result.status === 'correct') return 'Đúng'
    if (result.status === 'wrong') return 'Sai'
    if (result.status === 'blank') return 'Chưa làm'
    return `Đúng ${result.right}/${result.total} ý`
}

/** Dấu không dựa vào màu cho từng trạng thái: đúng ✓, đúng một phần ◐, sai ✕, chưa làm –. */
function StatusIcon({ result }: { result: QuestionResult | undefined }) {
    if (!result) return null
    const Icon = { correct: Check, partial: Contrast, wrong: X, blank: Minus }[result.status]
    return <Icon className={practiceStyles.statusIcon} aria-hidden="true" />
}

/** Kết quả một lượt luyện: từng câu đúng/sai, bài em làm và đáp án đúng. Bố cục theo màn Xem bài làm của phòng thi. */
export function StudentPracticeResult({ state, retrying, retryError, onRetry }: {
    state: PracticeAttemptState & { result: PracticeResult }
    retrying: boolean
    retryError: string
    onRetry: () => void
}) {
    const { result, paper, attempt_id: attemptId } = state
    const checked = Object.keys(result.questions).length
    const id = useId()
    const heading = useRef<HTMLHeadingElement>(null)
    const [current, setCurrent] = useState<number>()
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
        <section className={`${styles.room} ${styles.releasedReview}`}>
            <header className={styles.reviewBanner}>
                <nav className={styles.reviewBannerPath} aria-label="Vị trí trong Tự luyện">
                    <Link href="/student-practice" className={styles.reviewBack}>
                        <span className={styles.reviewBannerIcon} aria-hidden="true"><ClipboardCheck size={17} /></span>
                        Tự luyện
                    </Link>
                    <div className={styles.reviewBannerCurrent} aria-current="page">
                        <span className={styles.reviewBannerSeparator} aria-hidden="true" />
                        <h1 ref={heading} tabIndex={-1}>Kết quả luyện tập</h1>
                    </div>
                </nav>
            </header>
            <div className={styles.reviewToolbar}>
                <div className={practiceStyles.summary}>
                    <p className={styles.reviewPaperTitle}>{state.paper_title}</p>
                    {state.late && <span className={practiceStyles.status} data-status="partial">Nộp muộn</span>}
                    <p className={styles.reviewScore}>{checked ? <>
                        <span>Câu đúng / câu có đáp án</span><strong>{result.correct_count}/{checked}</strong>
                    </> : <strong>Chưa có đáp án đối chiếu</strong>}</p>
                    {result.statement_total > 0 && <p className={styles.reviewScore}>
                        <span>Ý đúng/sai</span><strong>{result.statement_right}/{result.statement_total}</strong>
                    </p>}
                </div>
                <div className={practiceStyles.actions}>
                    <button type="button" className={styles.primary} disabled={retrying} onClick={onRetry}>
                        <RotateCcw aria-hidden="true" />{retrying ? 'Đang mở…' : 'Làm lại'}
                    </button>
                    <Link href="/student-practice" className={styles.secondary}>Về Tự luyện</Link>
                </div>
            </div>
            {state.status === 'auto_submitted' && <p className={practiceStyles.note}>Đã hết giờ, hệ thống chấm theo bài em đã lưu.</p>}
            {state.personal && Object.keys(result.questions).length < state.question_count &&
                <p className={practiceStyles.note}>Em có thể bổ sung đáp án cho câu đã làm trong Ngân hàng câu hỏi.</p>}
            {retryError && <p className={styles.error} role="alert">{retryError}</p>}
            <div className={styles.releasedLayout}>
                <nav aria-label="Xem câu trong bài luyện" className={styles.releasedNav}>
                    <h2 className={styles.releasedNavHeading}>Danh sách câu hỏi</h2>
                    <div className={styles.grid}>
                        {entries.map(({ question, label, shortLabel }, index) => {
                            const item = result.questions[question.id]
                            return <button key={question.id} type="button" className={practiceStyles.navStatus} data-status={item?.status}
                                aria-current={current === index ? 'true' : undefined}
                                aria-label={`${label}, ${statusLabel(item)}`} onClick={() => openQuestion(index)}>
                                {shortLabel}<StatusIcon result={item} />
                            </button>
                        })}
                    </div>
                </nav>
                <div className="grid min-w-0 gap-3">
                    {paper.kind === 'pdf' && paper.has_file &&
                        <div className={`${styles.pdf} rounded-xl border border-blue-100 bg-white`}><ExamPdf loadPdf={loadPdf} /></div>}
                    {entries.map(({ question, label }, index) => {
                        const item = result.questions[question.id]
                        const correct = result.correct_answers[question.id]
                        return (
                            <article key={question.id} id={`${id}-${index}`} tabIndex={-1}
                                className={`${styles.questionBody} ${styles.releasedQuestion} ${paperStyles.compactPaper} scroll-mt-24 focus-visible:outline-2 focus-visible:outline-blue-600`}>
                                <h2 className={styles.releasedQuestionNumber}>{label}</h2>
                                <span className={practiceStyles.status} data-status={item?.status}><StatusIcon result={item} />{statusLabel(item)}</span>
                                {paper.kind === 'structured' && <div className={styles.stem}>
                                    <ExamQuestionText blocks={question.content?.stem} edit={question.content?.edits.stem} loadImage={loadImage} lazyImages />
                                </div>}
                                <ExamAnswerFields question={question} answer={state.answers[question.id]} correct={correct}
                                    shortAnswerMatches={question.type === 'short_answer' && item && item.status !== 'blank' ? item.status === 'correct' : undefined}
                                    disabled onAnswer={() => {}} loadImage={loadImage} lazyImages />
                                {question.type === 'short_answer' && correct !== undefined && <p className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-emerald-800">
                                    Đáp án đúng <strong>{Array.isArray(correct) ? correct.join(' / ') : String(correct)}</strong>
                                </p>}
                            </article>
                        )
                    })}
                </div>
            </div>
        </section>
    )
}
