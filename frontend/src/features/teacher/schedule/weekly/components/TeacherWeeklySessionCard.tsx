import { teacherClassLabel } from '../../../sessions/services/teacherSessionService'
import { BookOpen } from 'lucide-react'
import { formatDayMonth } from '../../../../../lib/date'
import { teachingShifts } from '../../../sessions/types/teacherSessionTypes'
import type { TeacherSession } from '../../types/teacherScheduleTypes'
import styles from '../../components/TeacherSchedule.module.css'

type Props = {
    session: TeacherSession
    weekday: string
    onSelect: (session: TeacherSession) => void
}

export function TeacherWeeklySessionCard({ session, weekday, onSelect }: Props) {
    const { id, className, grade, date, shift, teachingWeek, topic } = session
    const duty = session.duty === 'cover' ? 'Làm thay' : session.duty === 'swap' ? 'Đổi ca' : ''
    const displayClassName = teacherClassLabel(className.replace(/^\[DEMO(?:\s+[^\]]+)?\]\s*(?=\S)/i, ''), grade)
    return (
        <button
            type="button"
            data-session-id={id}
            data-grade={grade}
            className={styles.session}
            onClick={() => onSelect(session)}
            aria-label={`${displayClassName}, ${weekday} ${formatDayMonth(date)}, ${teachingShifts[shift].label}, ${duty} ${topic}`}
        >
            {duty ? <span className={'mb-2 rounded-md px-1.5 py-0.5 text-[11px] font-bold ' +
                (session.duty === 'cover' ? 'bg-violet-100 text-violet-800' : 'bg-emerald-100 text-emerald-800')}>
                {duty}
            </span> : teachingWeek !== undefined && (
                <span className="mb-2 inline-flex max-w-full items-center gap-1 rounded-md bg-[#dbe8fa] px-1.5 py-0.5 text-[10px] leading-normal font-semibold text-[#275685]">
                    <BookOpen size={11} aria-hidden="true" className="shrink-0" />
                    <span>Tuần {teachingWeek}</span>
                </span>
            )}
            <strong className="max-w-full text-[13px] leading-snug font-bold tracking-[-.02em] text-balance">{displayClassName}</strong>
            {topic && <span className="mt-1 max-w-full text-[12px] leading-[1.4] text-[#345476]">{topic}</span>}
        </button>
    )
}
