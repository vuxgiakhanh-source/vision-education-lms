import { shortClassName, UNSET_TOPIC } from '../../../../../lib/text'
import type { WeeklySession } from '../types/weeklyScheduleTypes'
import styles from '../../studentScheduleClasses'

const statusLabels = { mine: 'Ca của bạn', transferred: 'Đã chuyển ca' }

export function StudentWeeklySessionCard({ session, shiftTime }: { session: WeeklySession; shiftTime: string }) {
    const { label, className, time, topic, status } = session
    const name = shortClassName(className ?? '')
    const statusLabel = status && statusLabels[status]
    return (
        <article
            data-status={status ?? 'other'}
            className={styles.session}
            aria-label={[className, label, topic, time, statusLabel].filter(Boolean).join(', ')}
            title={label}
        >
            <h2 className={'leading-[1.2] font-extrabold tracking-[-.02em] ' + (name.length > 6 ? 'text-[16px] [@media(981px<=width<=1400px)]:text-[14px]' : 'text-[20px]')}>{name}</h2>
            {topic !== UNSET_TOPIC && <p title={topic} className={styles.sessionText + ' mt-1 line-clamp-3 font-medium'}>{topic}</p>}
            <p className={styles.sessionText + ' mt-auto pt-2 font-semibold'}>
                {statusLabel ?? label}
                {time && time !== shiftTime && <time className="block font-medium tabular-nums">{time}</time>}
            </p>
        </article>
    )
}
