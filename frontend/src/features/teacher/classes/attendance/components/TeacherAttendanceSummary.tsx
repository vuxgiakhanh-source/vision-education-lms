import { useId, type CSSProperties, type ReactNode } from 'react'
import type { AttendanceStatus } from '../types/attendancePreview'

export const attendanceStatuses = [
    ['present', 'Có mặt', '#39a978'],
    ['absent', 'Vắng', '#ee6674'],
    ['pending', 'Chưa điểm danh', '#c5cee0'],
] as const

export function TeacherAttendanceSummary({ totals, children }: {
    totals: Record<AttendanceStatus, number>
    children?: ReactNode
}) {
    const titleId = useId()
    const total = totals.present + totals.absent + totals.pending
    const share = (count: number) => total ? count * 100 / total : 0

    return (
        <aside className="class-card attendance-overview" aria-labelledby={titleId}>
            <h2 id={titleId}>Tổng quan buổi học</h2>
            <div className="attendance-summary">
                <div className="attendance-ring" aria-hidden="true" style={{
                    '--attendance-present': `${share(totals.present)}%`,
                    '--attendance-marked': `${share(totals.present + totals.absent)}%`,
                } as CSSProperties}><span><strong>{total}</strong><small>Học sinh</small></span></div>
                <dl className="attendance-legend" aria-live="polite">
                    {attendanceStatuses.map(([id, title, color]) => (
                        <div key={id} data-attendance-state={id} style={{ '--attendance-key': color } as CSSProperties}>
                            <dt>{title}</dt><dd>{totals[id]}</dd><dd>{Math.round(share(totals[id]))}%</dd>
                        </div>
                    ))}
                </dl>
            </div>
            {children}
        </aside>
    )
}
