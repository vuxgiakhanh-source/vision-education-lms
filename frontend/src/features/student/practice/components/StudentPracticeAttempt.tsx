'use client'

import { primaryButton, secondaryButton } from '../../../../components/buttonClasses'
import { DialogHead } from '../../../../components/DialogHead'
import { ArrowLeft, ArrowRight, Bookmark, CheckCircle2, FileText, GraduationCap, LogOut, Send, Trash2 } from 'lucide-react'
import Image from 'next/image'
import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import logo from '../../../../assets/images/logo.webp'
import { ExamAnswerFields } from '../../../../components/exams/ExamAnswerFields'
import { ExamPdf } from '../../../../components/exams/ExamPdf'
import { ExamQuestionText } from '../../../../components/exams/ExamQuestionText'
import { StudentExamQuestionList } from '../../../../components/exams/StudentExamQuestionList'
import { StudentExamTimer } from '../../../../components/exams/StudentExamTimer'
import { isAnswerComplete, studentExamQuestions } from '../../../../components/exams/studentExamQuestions'
import * as ui from '../../../../components/exams/studentExamClasses'
import type { PracticeAttemptState } from '../types/studentPracticeTypes'
import { usePracticeAttempt } from './usePracticeAttempt'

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

/** Phòng luyện: cùng bố cục phòng thi, không giám sát, không toàn màn hình, không mã biên nhận. */
export function StudentPracticeAttempt({ initial, onFinished, onPaperClosed }: {
    initial: PracticeAttemptState
    onFinished: (state: PracticeAttemptState) => void
    onPaperClosed: () => void
}) {
    const attempt = usePracticeAttempt({ initial, onFinished, onPaperClosed })
    const { answers, inputLocked, status, timeUp, working } = attempt
    const paper = initial.paper
    const questionEntries = studentExamQuestions(paper)
    const questions = questionEntries.map(item => item.question)
    const viewKey = `practice-attempt:${initial.attempt_id}:view`
    const [{ questionIndex, marked }, setView] = useState(() => readQuestionView(viewKey, questions))
    const dialog = useRef<HTMLDialogElement>(null)
    const questionHeading = useRef<HTMLHeadingElement>(null)
    const question = questions[questionIndex]
    const entry = questionEntries[questionIndex]
    const answered = questions.filter(item => isAnswerComplete(item, answers[item.id])).length
    const confirmedSave = status.startsWith('Đã')

    useEffect(() => {
        try {
            sessionStorage.setItem(viewKey, JSON.stringify({ questionId: question?.id, marked: [...marked] }))
        } catch {
            // Vẫn làm bài bình thường khi trình duyệt chặn lưu trữ.
        }
    }, [viewKey, question?.id, marked])

    useEffect(() => {
        if (timeUp) dialog.current?.close()
    }, [timeUp])

    function goTo(index: number) {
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
        <section className={ui.room} data-student-exam-active>
            <header className={ui.topbar}>
                <div className={`${ui.brand} max-sm:hidden`}><Image src={logo} alt="" className={ui.brandLogo} /><span>Vision<br />Education</span></div>
                <div className={ui.identity}>
                    <h1 className={ui.identityTitle}>{initial.paper_title}</h1>
                    <div className={ui.badges}>
                        <span className={ui.badge}><GraduationCap className={ui.badgeIcon} aria-hidden="true" />Tự luyện</span>
                        <span className={ui.badge}><FileText className={ui.badgeIcon} aria-hidden="true" />{questions.length} câu</span>
                    </div>
                </div>
                <div className={ui.topActions(false)}>
                    <span className={ui.saveStatus(confirmedSave, false)} data-confirmed={confirmedSave || undefined} role="status">
                        {confirmedSave && <CheckCircle2 className={ui.saveStatusIcon} aria-hidden="true" />}{status}
                    </span>
                    <StudentExamTimer {...attempt.timing} />
                    <button type="button" className={ui.primary} disabled={working || !questions.length}
                        onClick={() => timeUp ? submit() : dialog.current?.showModal()}>
                        <Send aria-hidden="true" />{working ? 'Đang xử lý…' : timeUp ? 'Nộp lại' : 'Nộp bài'}
                    </button>
                </div>
            </header>
            {attempt.notice && <p className={ui.error} role="status">{attempt.notice}</p>}
            {attempt.error && <p className={ui.error} role="alert">{attempt.error}</p>}
            {timeUp && !attempt.error && <p className={ui.error} role="status">Đã hết giờ. Hệ thống đang nộp bài của em…</p>}
            <div className={ui.workspace}>
                <section className={ui.questionPanel} aria-labelledby="student-practice-question">
                    <header className={ui.questionHeader}>
                        <h2 ref={questionHeading} id="student-practice-question" tabIndex={-1} className={ui.questionHeading}>
                            {question ? <>
                                <strong>{entry.label}</strong>
                                {entry.usesPrintedNumbers ? ` · ${questions.length} câu` : ` / ${questions.length}`}
                            </> : 'Đề luyện'}
                        </h2>
                        {question && <button type="button" className={ui.iconButton} aria-label="Đánh dấu câu này"
                            aria-pressed={marked.has(question.id)} onClick={() => toggleMark(question.id)}>
                            <Bookmark className={ui.markIcon(marked.has(question.id))} aria-hidden="true" />
                        </button>}
                    </header>
                    {paper.kind === 'pdf' && paper.has_file &&
                        <div className={ui.pdf}><ExamPdf loadPdf={attempt.loadPdf} allowExternal={false} allowZoom /></div>}
                    {!question && <p className={ui.questionBody}>Đề chưa có phiếu trả lời.</p>}
                    {question && <div className={ui.questionBody}>
                        {paper.kind === 'structured' &&
                            <div className={ui.stem}><ExamQuestionText blocks={question.content?.stem} edit={question.content?.edits.stem} loadImage={attempt.loadImage} /></div>}
                        <ExamAnswerFields key={question.id} question={question} answer={answers[question.id]} disabled={inputLocked}
                            onAnswer={value => attempt.setAnswer(question.id, value)} loadImage={attempt.loadImage} />
                    </div>}
                </section>
                <StudentExamQuestionList entries={questionEntries} answers={answers} marked={marked}
                    current={questionIndex} answered={answered} onSelect={goTo} />
            </div>
            <footer className={ui.footer}>
                <div className={ui.footerActions}>
                    <Link href="/student-practice" className={ui.textButton} onClick={() => { void attempt.flush() }}>
                        <LogOut aria-hidden="true" />Về Tự luyện
                    </Link>
                    <button type="button" className={ui.textButton} disabled={!question || answers[question.id] === undefined || inputLocked}
                        onClick={() => attempt.setAnswer(question.id)}>
                        <Trash2 aria-hidden="true" />Xóa lựa chọn
                    </button>
                </div>
                <div className={ui.footerActions}>
                    <button type="button" className={ui.footerSecondary} disabled={questionIndex === 0} onClick={() => goTo(questionIndex - 1)}>
                        <ArrowLeft aria-hidden="true" />Câu trước
                    </button>
                    <button type="button" className={ui.footerPrimary} disabled={questionIndex + 1 >= questions.length} onClick={() => goTo(questionIndex + 1)}>
                        Câu tiếp theo<ArrowRight aria-hidden="true" />
                    </button>
                </div>
            </footer>
            <dialog ref={dialog} className={ui.confirm} aria-labelledby="student-practice-submit-title">
                <DialogHead icon={Send} title="Nộp bài luyện?" id="student-practice-submit-title" flush />
                <p>Em đã làm {answered}/{questions.length} câu{answered < questions.length ? `, còn ${questions.length - answered} câu chưa làm` : ''}. Sau khi nộp, em xem được đáp án và có thể làm lại đề.</p>
                <div>
                    <button type="button" className={secondaryButton} autoFocus onClick={() => dialog.current?.close()}>Làm tiếp</button>
                    <button type="button" className={primaryButton} disabled={working} onClick={submit}>Xác nhận nộp</button>
                </div>
            </dialog>
        </section>
    )
}
