import { shortClassName, UNSET_TOPIC } from '../../../../../lib/text'
import { teacherClassLabel } from '../../../sessions/services/teacherSessionService'
import { formatDayMonth, parseCenterDateTime } from '../../../../../lib/date'
import { teachingShifts } from '../../../sessions/types/teacherSessionTypes'
import type { TeacherSession } from '../../types/teacherScheduleTypes'
import styles from '../../components/teacherScheduleClasses'

type Props = {
    session: TeacherSession
    weekday: string
    isNext: boolean
    onSelect: (session: TeacherSession) => void
}

const stateLabels = { past: 'Đã qua', now: 'Đang dạy', next: 'Tiếp theo' }

function sessionState(session: TeacherSession, isNext: boolean) {
    const now = Date.now()
    if (parseCenterDateTime(session.endsAt) <= now) return 'past'
    if (parseCenterDateTime(session.startsAt) <= now) return 'now'
    return isNext ? 'next' : undefined
}

export function TeacherWeeklySessionCard({ session, weekday, isNext, onSelect }: Props) {
    const { id, className, grade, date, shift, teachingWeek, topic } = session
    const duty = session.duty === 'cover' ? 'Làm thay' : session.duty === 'swap' ? 'Đổi ca' : ''
    const unset = topic === UNSET_TOPIC
    const state = sessionState(session, isNext)
    const badge = duty || (state === 'now' || state === 'next' ? stateLabels[state] : '')
    const name = shortClassName(className)
    const label = [teacherClassLabel(className, grade), `${weekday} ${formatDayMonth(date)}`, teachingShifts[shift].label,
        teachingWeek !== undefined && `Buổi ${teachingWeek}`, duty, topic, state && stateLabels[state]].filter(Boolean).join(', ')
    return (
        <button
            type="button"
            data-session-id={id}
            data-grade={grade}
            data-state={state}
            className={styles.session}
            onClick={() => onSelect(session)}
            aria-label={label}
        >
            <strong className={'leading-[1.2] font-extrabold tracking-[-.02em] ' + (name.length > 6 ? 'text-[16px] [@media(981px<=width<=1400px)]:text-[14px]' : 'text-[20px]')}>{name}</strong>
            {!unset && <span title={topic} className="mt-1 line-clamp-3 text-[12.5px] leading-[1.4] font-medium">{topic}</span>}
            {(badge || teachingWeek !== undefined) && (
                <span className="mt-auto pt-2 text-[12.5px] leading-[1.35] font-semibold">{badge || `Buổi ${teachingWeek}`}</span>
            )}
        </button>
    )
}
