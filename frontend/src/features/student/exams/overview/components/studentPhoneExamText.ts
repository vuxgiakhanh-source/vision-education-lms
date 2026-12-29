import type { PhoneTone } from '../../../../../components/layout/student/StudentPhoneParts'
import { addCalendarDays, formatCenterDate, formatDayMonth, parseCenterDateTime } from '../../../../../lib/date'
import type { StudentExam } from '../../room/types/studentExamRoomTypes'

type ActiveState = Exclude<StudentExam['state'], 'submitted' | 'closed'>

const order: Record<ActiveState, number> = { in_progress: 0, open: 1, lobby: 2, upcoming: 3 }

type Pending<T extends StudentExam> = T & { state: ActiveState }

const isPending = <T extends StudentExam>(exam: T): exam is Pending<T> => exam.state in order
export const isHomework = (exam: StudentExam) => exam.kind === 'homework'
/** Giờ em phải xong bài: hạn của bài tập, giờ đóng của kỳ thi. */
export const examDeadline = (exam: StudentExam) => (isHomework(exam) ? exam.homework_due_at : null) ?? exam.closes_at

/** Bài đã đóng mà em chưa nộp: phân biệt chưa làm với đang chờ hệ thống chốt. */
export function closedExamLabel(exam: StudentExam) {
    if (exam.attempt_id !== null) return 'Đang chốt bài'
    return isHomework(exam) ? 'Quá hạn' : 'Không dự thi'
}

/** Bài còn chờ em làm: đang làm dở và đang mở đứng trước, rồi tới bài gần giờ hơn. */
export function pendingExams<T extends StudentExam>(exams: T[]) {
    const time = (exam: Pending<T>) => exam.state === 'upcoming' || exam.state === 'lobby' ? exam.opens_at : examDeadline(exam)
    return exams.filter(isPending).toSorted((first, second) =>
        order[first.state] - order[second.state] || time(first).localeCompare(time(second)))
}

export function examBadge(state: ActiveState): { label: string; tone: PhoneTone } {
    if (state === 'in_progress') return { label: 'Đang làm', tone: 'blue' }
    return state === 'open' ? { label: 'Đang mở', tone: 'green' } : { label: 'Sắp mở', tone: 'amber' }
}

/** Chữ trên nút vào bài; bài chưa tới giờ thì chưa có nút. */
export function examAction(exam: Pending<StudentExam>) {
    if (exam.state === 'in_progress') return 'Làm tiếp'
    if (exam.state === 'lobby') return 'Vào phòng chờ'
    if (exam.state === 'open') return isHomework(exam) ? 'Làm bài' : 'Vào thi'
}

export function examDay(value: string) {
    const date = value.slice(0, 10)
    const today = formatCenterDate(new Date())
    if (date === today) return value.slice(11, 13) >= '18' ? 'Tối nay' : 'Hôm nay'
    return date === addCalendarDays(today, 1) ? 'Ngày mai' : 'Ngày ' + formatDayMonth(date)
}

export function timeLeft(value: string) {
    const minutes = Math.floor((parseCenterDateTime(value) - new Date().getTime()) / 60_000)
    if (minutes < 1) return 'Sắp đóng'
    const days = Math.floor(minutes / 1440)
    const hours = Math.floor(minutes % 1440 / 60)
    if (days) return `Còn ${days} ngày${hours ? ` ${hours} giờ` : ''}`
    return hours ? `Còn ${hours} giờ${minutes % 60 ? ` ${minutes % 60} phút` : ''}` : `Còn ${minutes} phút`
}
