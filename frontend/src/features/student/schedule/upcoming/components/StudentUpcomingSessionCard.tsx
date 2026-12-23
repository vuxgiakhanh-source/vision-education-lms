import { BookOpen, Calendar } from 'lucide-react'
import { formatLocalDateTimeRange } from '../../../../../lib/date'
import type { UpcomingSession } from '../services/upcomingScheduleService'
import styles from '../../StudentSchedule.module.css'

interface StudentUpcomingSessionCardProps {
    session: UpcomingSession | null | undefined
    loadError: boolean
}

export function StudentUpcomingSessionCard({ session, loadError }: StudentUpcomingSessionCardProps) {
    return (
        <section className={styles.upcoming}>
            <svg
                aria-hidden="true"
                viewBox="0 0 120 120"
                className="pointer-events-none absolute -top-3 -right-3 size-28 opacity-75"
            >
                <path d="M42 0C55 34 86 58 120 66V0H42Z" fill="#E5EFFD" />
                <path d="M68 0C78 26 98 44 120 50V0H68Z" fill="#D6E6FC" />
            </svg>

            <div className="relative">
                <div className={styles.upcomingTitle}>
                    <Calendar aria-hidden="true" className={styles.upcomingIcon} strokeWidth={2.2} />
                    <h2>Buổi học tiếp theo</h2>
                </div>

                {session ? (
                    <>
                        <span className={styles.grade}>
                            {session.class_name && `${session.class_name} · `}Khối {session.grade}
                        </span>
                        <div className={`${styles.upcomingDetails} font-medium`}>
                            <p className="flex items-start gap-2">
                                <Calendar aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-slate-500" />
                                <span className="min-w-0 wrap-break-word">{formatLocalDateTimeRange(session.starts_at, session.ends_at)}</span>
                            </p>
                            <p className="flex items-start gap-2">
                                <BookOpen aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-slate-500" />
                                <span className="min-w-0 wrap-break-word">{session.topic.trim() || 'Buổi học'}</span>
                            </p>
                        </div>
                    </>
                ) : (
                    <p role="status" className="mt-3.5 text-sm leading-relaxed text-slate-600">
                        {loadError ? 'Không tải được buổi học tiếp theo.' : session === undefined ? 'Đang tải lịch…' : 'Chưa có thông tin buổi học tiếp theo.'}
                    </p>
                )}
            </div>
        </section>
    )
}
