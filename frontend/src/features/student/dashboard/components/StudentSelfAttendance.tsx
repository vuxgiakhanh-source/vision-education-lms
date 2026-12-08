import Link from 'next/link'
import { ArrowLeftRight, ClipboardCheck } from 'lucide-react'
import type { StudentAttendanceLesson } from '../services/studentAttendanceService'
import styles from '../pages/StudentDashboardPage.module.css'

export function StudentSelfAttendance({ lesson, saving, onCheckIn }: {
    lesson: StudentAttendanceLesson
    saving: boolean
    onCheckIn: () => void
}) {
    if (lesson.state === 'present') {
        return <span className={styles.pill + ' ' + styles.green} role="status">Đã điểm danh</span>
    }
    if (lesson.state === 'closed') return <span className={styles.pill + ' ' + styles.neutral}>Đã chốt điểm danh</span>
    return <>
        {lesson.state === 'open' && <button type="button" className={styles.primary} disabled={saving} onClick={onCheckIn}>
            <ClipboardCheck className={styles.icon} aria-hidden="true" />{saving ? 'Đang điểm danh…' : 'Điểm danh'}
        </button>}
        <Link className={styles.textLink} href="/student-schedule"><ArrowLeftRight className={styles.icon} aria-hidden="true" />Đổi lịch</Link>
    </>
}
