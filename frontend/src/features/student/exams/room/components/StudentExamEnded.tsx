import { CheckCircle2 } from 'lucide-react'
import type { ExamScore } from '../../../../../components/exams/examPaperTypes'
import { formatExamScore } from '../../../../../lib/score'
import styles from '../../../../../components/exams/StudentExamAttempt.module.css'

/** Màn sau khi lượt thi kết thúc: đã nhận bài, hết giờ chờ chốt, hoặc còn bản trên máy cần Nộp lại. */
export function StudentExamEnded({ receipt, receivedLate, deadlineReached, retrySubmit, status, score, working, locked, onRetry, onReview, onBack }: {
    receipt: string | null
    receivedLate: boolean
    deadlineReached: boolean
    retrySubmit: boolean
    status: string
    score: ExamScore | null
    working: boolean
    locked: boolean
    onRetry: () => void
    onReview: () => void
    onBack: () => void
}) {
    const formattedScore = score && formatExamScore(score)
    return (
        <section className={styles.receipt}>
            {receipt && <CheckCircle2 aria-hidden="true" />}
            <h2>{receipt ? 'Đã nhận bài thi' : deadlineReached ? 'Đã hết giờ làm bài' : 'Lượt thi đã kết thúc'}</h2>
            {deadlineReached && !receipt && !retrySubmit && <p>Hệ thống sẽ chốt theo đáp án đã lưu.</p>}
            {receipt && receivedLate && <p>Hệ thống đã nhận bản đến sau hạn.</p>}
            {!receipt && status && <p>{status}</p>}
            {formattedScore && <p role="status">Điểm <strong>{formattedScore}</strong></p>}
            <div className="flex flex-wrap justify-center gap-2">
                {retrySubmit && !receipt && <button type="button" className={styles.primary} disabled={working || locked} onClick={onRetry}>Nộp lại</button>}
                {receipt && <button type="button" className={styles.primary} onClick={onReview}>Xem bài làm</button>}
                <button type="button" className={styles.secondary} disabled={working || status === 'Đang lưu…'} onClick={onBack}>Về danh sách</button>
            </div>
        </section>
    )
}
