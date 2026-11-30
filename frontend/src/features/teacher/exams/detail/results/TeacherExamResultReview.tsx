import { useCallback, useEffect, useState } from 'react'
import { AnswerFields, QuestionText } from '../../../../student/exams/room/components/StudentExamAttempt'
import { StudentExamPdf } from '../../../../student/exams/room/components/StudentExamPdf'
import { formatExamScore } from '../../../../student/exams/room/utils/formatExamScore'
import { formatDayMonthYear } from '../../../../../lib/date'
import { loadDocxReviewImage, loadExamSourceContent } from '../../imports/sourceFileService'
import { getTeacherExamResultReview, type TeacherExamResultReview as ReviewData } from './teacherExamResultsService'
import detailStyles from '../TeacherExamDetails.module.css'
import styles from './TeacherExamResults.module.css'

export function TeacherExamResultReview({ examId, attemptId }: { examId: number; attemptId: number }) {
    const [result, setResult] = useState<ReviewData | 'loading' | 'failed'>('loading')
    const [revision, setRevision] = useState(0)
    const sourceId = typeof result === 'string' ? null : result.source_file_id
    const loadPdf = useCallback((signal: AbortSignal) => sourceId
        ? loadExamSourceContent(sourceId, signal)
        : Promise.reject(new Error('Kỳ thi không có tệp đề PDF.')), [sourceId])
    const loadImage = useCallback((reference: string, signal: AbortSignal) => sourceId
        ? loadDocxReviewImage(sourceId, reference, signal)
        : Promise.reject(new Error('Không có tệp ảnh.')), [sourceId])

    useEffect(() => {
        const controller = new AbortController()
        void getTeacherExamResultReview(examId, attemptId, controller.signal).then(data => {
            if (!controller.signal.aborted) setResult(data)
        }).catch(() => {
            if (!controller.signal.aborted) setResult('failed')
        })
        return () => controller.abort()
    }, [examId, attemptId, revision])

    if (result === 'loading') return <p className={detailStyles.notice} role="status">Đang tải bài đã nộp…</p>
    if (result === 'failed') return <p className={detailStyles.notice} role="status">
        Chưa mở được bài đã nộp.{' '}
        <button type="button" onClick={() => { setResult('loading'); setRevision(value => value + 1) }}>Thử lại</button>
    </p>

    const score = formatExamScore(result)
    return (
        <div className={styles.reviewBody}>
            <p>
                Lượt {result.attempt_no}
                {result.submitted_at && ` · Nộp lúc ${result.submitted_at.slice(11, 16)} · ${formatDayMonthYear(result.submitted_at.slice(0, 10))}`}
                {score && <> · Điểm <strong>{score}</strong></>}
            </p>
            {result.paper.kind === 'pdf' && sourceId && <div className={styles.reviewPdf}><StudentExamPdf loadPdf={loadPdf} /></div>}
            {result.paper.sections.map((section, index) => (
                <section key={index} className={styles.reviewSection}>
                    {section.title && <h3>{section.title}</h3>}
                    {section.questions.map(question => (
                        <article key={question.id} className={styles.reviewQuestion}>
                            <h4>Câu {question.number}</h4>
                            {question.content && <p><QuestionText blocks={question.content.stem} edit={question.content.edits.stem} loadImage={loadImage} lazyImages /></p>}
                            <AnswerFields question={question} answer={result.answers[question.id]} correct={result.correct_answers?.[question.id]}
                                shortAnswerMatches={result.short_answer_matches?.[question.id]} disabled onAnswer={() => {}} loadImage={loadImage} lazyImages />
                        </article>
                    ))}
                </section>
            ))}
        </div>
    )
}
