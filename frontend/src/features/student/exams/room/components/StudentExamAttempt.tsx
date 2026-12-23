'use client'

import { confirmDialog } from '../../../../../components/confirmDialog'
import { ArrowLeft, ArrowRight, Bookmark, CheckCircle2, FileText, GraduationCap, Send, Trash2 } from 'lucide-react'
import Image from 'next/image'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import logo from '../../../../../assets/images/logo.webp'
import { ExamAnswerFields } from '../../../../../components/exams/ExamAnswerFields'
import { ExamPdf } from '../../../../../components/exams/ExamPdf'
import { ExamQuestionText } from '../../../../../components/exams/ExamQuestionText'
import { isFullscreen, isFullscreenSupported, subscribeFullscreen } from '../integrity/fullscreen'
import { StudentExamFullscreenNotice } from '../integrity/components/StudentExamFullscreenNotice'
import { StudentExamIntegrityBanner } from '../integrity/components/StudentExamIntegrityBanner'
import type { StudentAttemptDraft } from '../services/studentAttemptDraft'
import type { StartedExam } from '../types/studentExamRoomTypes'
import { StudentExamEnded } from './StudentExamEnded'
import { StudentExamQuestionList } from '../../../../../components/exams/StudentExamQuestionList'
import { StudentExamTimer } from '../../../../../components/exams/StudentExamTimer'
import { isAnswerComplete, studentExamQuestions } from '../../../../../components/exams/studentExamQuestions'
import { deferLoginDuringAttempt } from '../../../../auth/session/authenticatedApi'
import { useStudentAttempt } from './useStudentAttempt'
import { formatExamScore } from '../../../../../lib/score'
import styles from '../../../../../components/exams/StudentExamAttempt.module.css'

function readQuestionView(key: string, questions: { id: string }[]) {
    try {
        const saved = JSON.parse(sessionStorage.getItem(key) ?? 'null')
        const marked = Array.isArray(saved?.marked) ? new Set(saved.marked) : new Set()
        return {
            questionIndex: Math.max(0, questions.findIndex(item => item.id === saved?.questionId)),
            marked: new Set(questions.filter(item => marked.has(item.id)).map(item => item.id)),
        }
    } catch {
        return { questionIndex: 0, marked: new Set<string>() }
    }
}

export function StudentExamAttempt({ started, examId, draftKey, restoredDraft, onBack, onReview, onResumeFullscreen }: {
    started: StartedExam
    examId: number
    draftKey: string
    restoredDraft: StudentAttemptDraft | null
    onBack: () => void
    onReview: () => void
    onResumeFullscreen: () => Promise<boolean>
}) {
    const attempt = useStudentAttempt({ started, examId, draftKey, restoredDraft })
    const { answers, attemptEnded, canWrite, deadlineReached, inputLocked, locked, retrySubmit, status, working } = attempt
    useEffect(() => {
        if (started.status === 'in_progress' && canWrite) return deferLoginDuringAttempt()
    }, [started.status, canWrite])
    const questionEntries = studentExamQuestions(started.paper)
    const questions = questionEntries.map(item => item.question)
    // Đồng bộ đáp án có thể xóa bản nháp, nên lưu vị trí đọc riêng trong tab này.
    const viewKey = draftKey + ':view'
    const [{ questionIndex, marked }, setView] = useState(() => readQuestionView(viewKey, questions))
    // Mặc định xem từng câu; em tự chuyển sang Cả trang. Bản cả trang không tải được thì quay về từng câu và báo.
    const [showPages, setShowPages] = useState(false)
    const [pagesFailed, setPagesFailed] = useState(false)
    const dialog = useRef<HTMLDialogElement>(null)
    const answerJump = useRef<HTMLButtonElement>(null)
    const answerHeading = useRef<HTMLHeadingElement>(null)
    const readingPosition = useRef(0)
    const questionHeading = useRef<HTMLHeadingElement>(null)
    const fullscreen = useSyncExternalStore(subscribeFullscreen, isFullscreen, () => false)
    // Máy không hỗ trợ toàn màn hình (iPhone Safari) thì không khóa màn làm bài.
    const fullscreenPaused = !fullscreen && !attemptEnded && isFullscreenSupported()
    const question = questions[questionIndex]
    const entry = questionEntries[questionIndex]
    const answered = questions.filter(item => isAnswerComplete(item, answers[item.id])).length
    const hasPdf = (started.paper.kind === 'pdf' || showPages) && started.paper.has_file
    const confirmedSave = status.startsWith('Đã')

    useEffect(() => {
        try {
            if (attemptEnded) sessionStorage.removeItem(viewKey)
            else sessionStorage.setItem(viewKey, JSON.stringify({ questionId: question?.id, marked: [...marked] }))
        } catch {
            // Vẫn làm bài bình thường khi trình duyệt chặn lưu trữ.
        }
    }, [attemptEnded, viewKey, question?.id, marked])

    useEffect(() => {
        if (fullscreenPaused || deadlineReached) dialog.current?.close()
    }, [deadlineReached, fullscreenPaused])

    function jumpToAnswers() {
        readingPosition.current = window.scrollY
        answerHeading.current?.focus({ preventScroll: true })
        answerHeading.current?.scrollIntoView({ block: 'start' })
    }

    function returnToPaper() {
        // Only move the outer page. Keep the PDF viewer mounted with its page, zoom and scroll offsets.
        answerJump.current?.focus({ preventScroll: true })
        window.scrollTo({ top: readingPosition.current })
    }

    function goTo(index: number) {
        readingPosition.current = 0
        setView(previous => ({ ...previous, questionIndex: index }))
        requestAnimationFrame(() => questionHeading.current?.focus())
    }

    function toggleMark(id: string) {
        setView(previous => {
            const next = new Set(previous.marked)
            if (next.has(id)) next.delete(id)
            else next.add(id)
            return { ...previous, marked: next }
        })
    }

    function submit() {
        dialog.current?.close()
        void attempt.submit()
    }

    return (
        <section className={styles.room} data-student-exam-active data-fullscreen-paused={fullscreenPaused || undefined}>
            {fullscreenPaused && <StudentExamFullscreenNotice onResume={onResumeFullscreen} />}
            <header className={styles.topbar}>
                <div className={styles.brand}><Image src={logo} alt="" /><span>Vision<br />Education</span></div>
                <div className={styles.identity}>
                    <h1>{started.paper.title}</h1>
                    <div className={styles.badges}>
                        <span><GraduationCap aria-hidden="true" />Toán</span>
                        <span><FileText aria-hidden="true" />{questions.length} câu</span>
                    </div>
                </div>
                {!attemptEnded && (
                    <div className={styles.topActions}>
                        <span className={styles.saveStatus} data-confirmed={confirmedSave || undefined} role="status">
                            {confirmedSave && <CheckCircle2 aria-hidden="true" />}{status}
                        </span>
                        {hasPdf && question && !attempt.control && (
                            <button type="button" ref={answerJump} className={styles.answerJump} onClick={jumpToAnswers}>
                                Trả lời <span aria-hidden="true">↓</span>
                            </button>
                        )}
                        <StudentExamTimer {...attempt.timing} />
                        <button type="button" className={styles.primary} disabled={!canWrite || working || !questions.length || locked}
                            onClick={() => retrySubmit ? submit() : dialog.current?.showModal()}>
                            <Send aria-hidden="true" />{working ? 'Đang xử lý…' : retrySubmit ? 'Nộp lại' : 'Nộp bài'}
                        </button>
                    </div>
                )}
            </header>
            {!attempt.control && attempt.error && <p className={styles.error} role="alert">{attempt.error}</p>}
            {!attemptEnded && locked && (
                <button type="button" className={styles.secondary} onClick={onBack}>Về danh sách kỳ thi</button>
            )}
            {!attemptEnded && canWrite && <StudentExamIntegrityBanner {...attempt.integrity} />}
            {!attemptEnded && !canWrite && started.takeover_required && (
                <div className={styles.deviceNotice}>
                    <span>Lượt thi đang mở trên thiết bị khác.</span>
                    <button type="button" className={styles.secondary} disabled={working} onClick={async () => {
                        if (await confirmDialog('Thiết bị này sẽ tiếp tục từ đáp án đã đồng bộ. Đáp án chưa đồng bộ trên máy cũ sẽ không chuyển sang. Bạn muốn đổi thiết bị?')) {
                            void attempt.changeDevice()
                        }
                    }}>Tiếp tục trên thiết bị này</button>
                </div>
            )}
            {attempt.control ? (
                <section className={styles.receipt} role="status">
                    {attempt.control.action === 'cancelled' ? (
                        <h2>Giáo viên đã hủy kỳ thi</h2>
                    ) : (
                        <>
                            <h2>Giáo viên đã thu bài</h2>
                            <p>Hệ thống chấm theo đáp án đã lưu trên máy chủ.</p>
                            {attempt.score && <p role="status">Điểm <strong>{formatExamScore(attempt.score)}</strong></p>}
                            <button type="button" className={styles.primary} onClick={onReview}>Xem bài làm</button>
                        </>
                    )}
                    <button type="button" className={styles.secondary} onClick={onBack}>Về danh sách</button>
                </section>
            ) : attemptEnded ? (
                <StudentExamEnded receipt={attempt.receipt} receivedLate={attempt.receivedLate} deadlineReached={deadlineReached}
                    retrySubmit={retrySubmit} status={status} score={attempt.score} working={working} locked={locked}
                    onRetry={submit} onReview={onReview} onBack={onBack} />
            ) : (
                <>
                    <div className={styles.workspace}>
                        <section className={styles.questionPanel} aria-labelledby="student-exam-question">
                            <header className={styles.questionHeader}>
                                <h2 ref={questionHeading} id="student-exam-question" tabIndex={-1}>
                                    {question ? <>
                                        <strong>{entry.label}</strong>
                                        {entry.usesPrintedNumbers ? ` · ${questions.length} câu` : ` / ${questions.length}`}
                                    </> : 'Đề thi'}
                                </h2>
                                {question && <button type="button" className={styles.iconButton} aria-label="Đánh dấu câu này"
                                    aria-pressed={marked.has(question.id)} onClick={() => toggleMark(question.id)}>
                                    <Bookmark aria-hidden="true" />
                                </button>}
                            </header>
                            {started.paper.page_view && (
                                <div className={styles.viewOptions} role="group" aria-label="Cách xem đề">
                                    <button type="button" className={styles.secondary} aria-pressed={!showPages} onClick={() => setShowPages(false)}>Từng câu</button>
                                    <button type="button" className={styles.secondary} aria-pressed={showPages} onClick={() => {
                                        setPagesFailed(false)
                                        setShowPages(true)
                                    }}>Cả trang</button>
                                    {pagesFailed && <p role="status" className={styles.viewNotice}>Chưa tải được bản cả trang. Đang hiện từng câu, bấm Cả trang để thử lại.</p>}
                                </div>
                            )}
                            {hasPdf &&
                                <div className={styles.pdf}><ExamPdf loadPdf={attempt.loadPdf} allowExternal={false} allowZoom
                                    onFailed={started.paper.kind === 'pdf' ? undefined : () => {
                                        setShowPages(false)
                                        setPagesFailed(true)
                                    }} /></div>}
                            {!question && <p className={styles.questionBody}>Kỳ thi chưa có phiếu trả lời.</p>}
                            {question && <div className={styles.questionBody}>
                                {hasPdf && <div className={styles.answerNav}>
                                    <h3 ref={answerHeading} tabIndex={-1}>Đáp án · {entry.label}</h3>
                                    <button type="button" onClick={returnToPaper}>
                                        <span aria-hidden="true">↑</span> Về đề
                                    </button>
                                </div>}
                                {started.paper.kind === 'structured' && !showPages &&
                                    <div className={styles.stem}><ExamQuestionText blocks={question.content?.stem} edit={question.content?.edits.stem} loadImage={attempt.loadImage} /></div>}
                                <ExamAnswerFields key={question.id} question={showPages ? { ...question, content: undefined } : question} answer={answers[question.id]} disabled={inputLocked}
                                    onAnswer={value => attempt.setAnswer(question.id, value)} loadImage={attempt.loadImage} />
                            </div>}
                        </section>
                        <StudentExamQuestionList entries={questionEntries} answers={answers} marked={marked}
                            current={questionIndex} answered={answered} onSelect={goTo} />
                    </div>
                    <footer className={styles.footer}>
                        <div className={styles.footerActions}>
                            <button type="button" className={styles.textButton} disabled={!question || answers[question.id] === undefined || inputLocked}
                                onClick={() => attempt.setAnswer(question.id)}>
                                <Trash2 aria-hidden="true" />Xóa lựa chọn
                            </button>
                        </div>
                        <div className={styles.footerActions}>
                            <button type="button" className={styles.secondary} disabled={questionIndex === 0} onClick={() => goTo(questionIndex - 1)}>
                                <ArrowLeft aria-hidden="true" />Câu trước
                            </button>
                            <button type="button" className={styles.primary} disabled={questionIndex + 1 >= questions.length} onClick={() => goTo(questionIndex + 1)}>
                                Câu tiếp theo<ArrowRight aria-hidden="true" />
                            </button>
                        </div>
                    </footer>
                </>
            )}
            {!attemptEnded && <dialog ref={dialog} className={styles.confirm} aria-labelledby="student-exam-submit-title">
                <h2 id="student-exam-submit-title">Nộp bài thi?</h2>
                <p>Bạn đã làm {answered}/{questions.length} câu. Sau khi nộp, bạn không thể sửa đáp án.</p>
                <div>
                    <button type="button" className={styles.secondary} autoFocus onClick={() => dialog.current?.close()}>Làm tiếp</button>
                    <button type="button" className={styles.primary} disabled={working || attemptEnded || locked || !canWrite} onClick={submit}>Xác nhận nộp</button>
                </div>
            </dialog>}
        </section>
    )
}
