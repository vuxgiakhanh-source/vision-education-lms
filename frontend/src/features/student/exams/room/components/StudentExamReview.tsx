'use client'

import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { MonitorCheck } from 'lucide-react'
import { StudentPhoneTitle } from '../../../../../components/layout/student/StudentPhoneTitle'
import { ExamAnswerFields } from '../../../../../components/exams/ExamAnswerFields'
import { ExamPdf } from '../../../../../components/exams/ExamPdf'
import { ExamQuestionText } from '../../../../../components/exams/ExamQuestionText'
import { loadStudentExamReview, loadStudentReviewImage, loadStudentReviewPdf } from '../services/studentExamRoomService'
import type { StudentExamReviewData, StudentQuestion } from '../types/studentExamRoomTypes'
import { studentExamQuestions } from '../../../../../components/exams/studentExamQuestions'
import { formatExamScore } from '../../../../../lib/score'
import { useLiveRevision } from '../../../../../lib/useLiveRevision'
import { compactPaper } from '../../../../../components/exams/examPaperClasses'
import * as ui from '../../../../../components/exams/studentExamClasses'

export function StudentExamReview({ examId, attemptId, includeAnswers, onBack }: {
    examId: number
    attemptId: number
    includeAnswers: boolean
    onBack: () => void
}) {
    const [result, setResult] = useState<StudentExamReviewData | 'loading' | 'failed'>('loading')
    const [revision, setRevision] = useState(0)
    const heading = useRef<HTMLHeadingElement>(null)

    const live = useLiveRevision(true, 'exams', 'scores')
    useEffect(() => { heading.current?.focus() }, [])

    useEffect(() => {
        const controller = new AbortController()
        void loadStudentExamReview(examId, attemptId, includeAnswers, controller.signal).then((data) => {
            if (!controller.signal.aborted) setResult(data)
        }).catch(() => {
            if (!controller.signal.aborted) setResult('failed')
        })
        return () => controller.abort()
    }, [attemptId, examId, includeAnswers, revision, live])

    const released = typeof result !== 'string' && result.correct_answers !== undefined
    const score = typeof result !== 'string' ? formatExamScore(result) : null

    return (
        <section className={released ? ui.releasedReviewRoom : `${ui.room} rounded-2xl max-sm:min-h-0 max-sm:bg-none sm:p-6`}>
            <StudentPhoneTitle title="Xem bài làm" back={{ label: 'Về phòng thi', onClick: onBack }} focus />
            <header className={ui.reviewBanner}>
                <nav className={ui.reviewBannerPath} aria-label="Vị trí trong Phòng thi ảo">
                    <button type="button" className={ui.reviewBack} onClick={onBack}>
                        <span className={ui.reviewBannerIcon} aria-hidden="true"><MonitorCheck size={17} /></span>
                        Phòng thi ảo
                    </button>
                    <div className={ui.reviewBannerCurrent} aria-current="page">
                        <span className={ui.reviewBannerSeparator} aria-hidden="true" />
                        <h1 ref={heading} tabIndex={-1}>Xem bài làm</h1>
                    </div>
                </nav>
            </header>
            {typeof result !== 'string' && (
                <div className={ui.reviewToolbar}>
                    <p className={ui.reviewPaperTitle}>{result.paper.title}</p>
                    {score && <p className={ui.reviewScore}>
                        <span>Điểm</span>
                        <strong>{score}</strong>
                    </p>}
                    {!released && <p className="text-[.85rem] text-[#526d94]">
                        {result.answers_enabled ? 'Đáp án sẽ hiện khi kỳ thi kết thúc.' : 'Cô không mở đáp án cho kỳ thi này.'}
                    </p>}
                </div>
            )}
            {result === 'loading' ? <p role="status">Đang tải bài đã nộp…</p> : result === 'failed' ? (
                <div>
                    <p role="alert">Chưa mở được bài đã nộp.</p>
                    <button type="button" className={ui.secondary} onClick={() => {
                        setResult('loading')
                        setRevision((value) => value + 1)
                    }}>Thử lại</button>
                </div>
            ) : <ReviewedPaper examId={examId} attemptId={attemptId} result={result} />}
        </section>
    )
}

function ReviewedPaper({ examId, attemptId, result }: { examId: number; attemptId: number; result: StudentExamReviewData }) {
    const [index, setIndex] = useState(0)
    const id = useId()
    const questionList = useRef<HTMLDivElement>(null)
    const questionNav = useRef<HTMLElement>(null)
    const jumpedTo = useRef<{ index: number; top: number } | null>(null)
    const questionEntries = studentExamQuestions(result.paper)
    const questions = questionEntries.map(item => item.question)
    const question = questions[index]
    const released = result.correct_answers !== undefined
    const loadPdf = useCallback((signal: AbortSignal) =>
        loadStudentReviewPdf(examId, attemptId, signal, result.pdf_size), [attemptId, examId, result.pdf_size])
    const loadImage = useCallback((reference: string, signal: AbortSignal) =>
        loadStudentReviewImage(examId, attemptId, reference, signal), [attemptId, examId])

    useEffect(() => {
        const list = questionList.current
        const nav = questionNav.current
        if (!released || !list || !nav) return
        const cards = list.querySelectorAll<HTMLElement>('article[id]')
        if (!cards.length) return

        let frame: number | null = null
        const updateCurrentQuestion = () => {
            frame = null
            const jump = jumpedTo.current
            if (jump && Math.abs(cards[jump.index].getBoundingClientRect().top - jump.top) < 1) return
            jumpedTo.current = null
            const navBounds = nav.getBoundingClientRect()
            const navAboveQuestions = navBounds.left < cards[0].getBoundingClientRect().right
            const readingLine = navAboveQuestions ? navBounds.bottom + 24 : Math.min(136, window.innerHeight / 3)
            let left = 0
            let right = cards.length - 1
            while (left < right) {
                const middle = Math.ceil((left + right) / 2)
                if (cards[middle].getBoundingClientRect().top <= readingLine) left = middle
                else right = middle - 1
            }
            const last = cards[cards.length - 1].getBoundingClientRect()
            const atEnd = last.top > readingLine && last.bottom <= window.innerHeight &&
                cards[0].getBoundingClientRect().top < readingLine
            setIndex(atEnd ? cards.length - 1 : left)
        }

        function scheduleUpdate() {
            if (frame === null) frame = window.requestAnimationFrame(updateCurrentQuestion)
        }

        const observer = new ResizeObserver(scheduleUpdate)
        observer.observe(list)
        window.addEventListener('scroll', scheduleUpdate, { capture: true, passive: true })
        window.addEventListener('resize', scheduleUpdate)
        scheduleUpdate()
        return () => {
            observer.disconnect()
            window.removeEventListener('scroll', scheduleUpdate, true)
            window.removeEventListener('resize', scheduleUpdate)
            if (frame !== null) window.cancelAnimationFrame(frame)
        }
    }, [released])

    useEffect(() => {
        if (!released) return
        const strip = questionNav.current?.querySelector('div')
        const active = strip?.querySelector('[aria-current="step"]')
        if (!strip || !active || strip.scrollWidth <= strip.clientWidth) return
        const item = active.getBoundingClientRect()
        const viewport = strip.getBoundingClientRect()
        if (item.left < viewport.left || item.right > viewport.right) {
            strip.scrollLeft += (item.left + item.right - viewport.left - viewport.right) / 2
        }
    }, [index, released])

    function openQuestion(questionIndex: number) {
        setIndex(questionIndex)
        if (released) {
            const target = document.getElementById(`${id}-${questionIndex}`)
            if (target) {
                target.focus({ preventScroll: true })
                target.scrollIntoView({ block: 'start', behavior: 'instant' })
                jumpedTo.current = { index: questionIndex, top: target.getBoundingClientRect().top }
            }
        }
    }

    const navigation = (
        <nav ref={questionNav} aria-label="Xem câu trong bài đã nộp" className={released ? ui.releasedNav : 'self-start rounded-xl border border-blue-100 bg-white p-4'}>
            <h2 className={released ? ui.releasedNavHeading : 'mb-3 font-extrabold'}>Danh sách câu hỏi</h2>
            <div className={released ? ui.releasedGrid : ui.grid}>
                {questionEntries.map(({ question: item, label, shortLabel }, questionIndex) => (
                    <button key={item.id} type="button" aria-label={label}
                        className={ui.gridButton({ current: questionIndex === index, released })}
                        aria-current={questionIndex === index ? 'step' : undefined}
                        onClick={() => openQuestion(questionIndex)}>{shortLabel}</button>
                ))}
            </div>
        </nav>
    )

    return (
        <div className={released ? ui.releasedLayout : 'grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,18rem)]'}>
            {released && navigation}
            <div ref={questionList} className={released ? 'grid min-w-0 gap-3' : 'min-w-0 overflow-hidden rounded-xl border border-blue-100 bg-white'}>
                {result.paper.kind === 'pdf' && result.paper.has_file && (
                    <div className={`${ui.pdf}${released ? ' rounded-xl border border-blue-100 bg-white' : ''}`}><ExamPdf loadPdf={loadPdf} /></div>
                )}
                {released ? questionEntries.map(({ question: item, label }, questionIndex) => (
                    <ReviewedQuestion key={item.id} id={`${id}-${questionIndex}`} question={item} label={label} result={result} loadImage={loadImage} />
                )) : question && <ReviewedQuestion question={question} label={questionEntries[index].label} result={result} loadImage={loadImage} />}
            </div>
            {!released && navigation}
        </div>
    )
}

function ReviewedQuestion({ id, question, label, result, loadImage }: {
    id?: string
    question: StudentQuestion
    label: string
    result: StudentExamReviewData
    loadImage: (reference: string, signal: AbortSignal) => Promise<Blob>
}) {
    const answer = result.answers[question.id]
    const correct = result.correct_answers?.[question.id]
    return (
        <article id={id} tabIndex={id ? -1 : undefined}
            className={id ? `${ui.releasedQuestion} ${compactPaper} scroll-mt-24 focus-visible:outline-2 focus-visible:outline-blue-600` : ui.questionBody}>
            <h2 className={id ? ui.releasedQuestionNumber : 'mb-3 font-extrabold'}>{label}</h2>
            {result.paper.kind === 'structured' && <div className={id ? ui.releasedStem : ui.stem}>
                <ExamQuestionText blocks={question.content?.stem} edit={question.content?.edits.stem} loadImage={loadImage} lazyImages={Boolean(id)} />
            </div>}
            <ExamAnswerFields key={question.id} question={question} answer={answer} correct={correct}
                shortAnswerMatches={result.short_answer_matches?.[question.id]} disabled onAnswer={() => {}} loadImage={loadImage} lazyImages={Boolean(id)} />
            {question.type === 'short_answer' && correct !== undefined && <p className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-emerald-800">
                Đáp án đúng <strong>{Array.isArray(correct) ? correct.join(' / ') : String(correct)}</strong>
            </p>}
        </article>
    )
}
