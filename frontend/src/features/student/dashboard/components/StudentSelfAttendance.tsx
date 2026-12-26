import Link from 'next/link'
import { ArrowLeftRight, ClipboardCheck } from 'lucide-react'
import type { StudentAttendanceLesson } from '../services/studentAttendanceService'
import styles from '../studentDashboardClasses'

/** Lời nhắc khi em không tự điểm danh được nữa. */
export const attendanceNotes = {
    absent: 'Giáo viên đã ghi Vắng. Em hãy nhờ giáo viên chỉnh lại điểm danh.',
    teacher_controlled: 'Giáo viên đã chỉnh điểm danh. Em hãy nhờ giáo viên kiểm tra lại.',
}

export function StudentSelfAttendance({ lesson, saving, refreshing, onCheckIn, onRefresh }: {
    lesson: StudentAttendanceLesson
    saving: boolean
    refreshing: boolean
    onCheckIn: () => void
    onRefresh: () => void
}) {
    if (lesson.state === 'present') {
        return <span className={styles.pill + ' ' + styles.green} role="status">Đã điểm danh</span>
    }
    if (lesson.state === 'absent') return <>
        <span role="status">{attendanceNotes.absent}</span>
        <button type="button" className={styles.textLink} disabled={refreshing} onClick={onRefresh}>
            {refreshing ? 'Đang cập nhật…' : 'Cập nhật điểm danh'}
        </button>
    </>
    if (lesson.state === 'teacher_controlled') return <span role="status">{attendanceNotes.teacher_controlled}</span>
    if (lesson.state === 'closed') return <span className={styles.pill + ' ' + styles.neutral}>Đã chốt điểm danh</span>
    return <>
        {lesson.state === 'open' && <button type="button" className={styles.primary} disabled={saving} onClick={onCheckIn}>
            <ClipboardCheck className={styles.icon} aria-hidden="true" />{saving ? 'Đang điểm danh…' : 'Điểm danh'}
        </button>}
        <Link className={styles.textLink} href="/student-schedule"><ArrowLeftRight className={styles.icon} aria-hidden="true" />Đổi lịch</Link>
    </>
}
