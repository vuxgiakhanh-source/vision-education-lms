import type { AttendanceStatus } from '../types/attendancePreview'
import { attendanceStatuses } from './TeacherAttendanceSummary'

export function TeacherAttendanceStatusSelect({ student, status, disabled, onChange }: {
    student: string
    status: AttendanceStatus
    disabled?: boolean
    onChange: (status: AttendanceStatus) => void
}) {
    return (
        <select className="attendance-status" data-status={status} aria-label={`Trạng thái điểm danh của ${student}`}
            value={status} disabled={disabled} onChange={event => onChange(event.target.value as AttendanceStatus)}>
            {attendanceStatuses.map(([value, title]) => <option key={value} value={value}>{title}</option>)}
        </select>
    )
}
