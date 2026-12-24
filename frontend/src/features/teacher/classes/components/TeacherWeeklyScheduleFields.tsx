import { DateInput } from '../../../../components/DateInput'
import { Plus, Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { scheduleHorizon } from '../../../../lib/date'
import { teachingShiftIds, teachingShifts, type TeachingShift } from '../../sessions/types/teacherSessionTypes'
import { classWeekdays } from '../create/types/classSetup'
import styles from '../create/components/teacherCreateClassDialogClasses'
import buttons from './teacherClassesPageClasses'

export type WeeklySlot = { weekday: number; shift: TeachingShift }
export type WeeklySchedule = { weeklySlots: WeeklySlot[]; firstDate: string; lastDate: string }

/** Đọc lịch tuần từ form. Trả về câu báo lỗi nếu lịch chưa hợp lệ. */
export function readWeeklySchedule(data: FormData): WeeklySchedule | string {
    const weekdays = data.getAll('weekday')
    const shifts = data.getAll('shift')
    const weeklySlots = weekdays.flatMap((day, index) => {
        const weekday = Number(day)
        const shift = teachingShiftIds.find(value => value === shifts[index])
        return day !== '' && classWeekdays[weekday] && shift ? [{ weekday, shift }] : []
    })
    const firstDate = String(data.get('firstDate') ?? '')
    const lastDate = String(data.get('lastDate') ?? '')
    if (!weeklySlots.length || weeklySlots.length !== weekdays.length || shifts.length !== weekdays.length || !firstDate) {
        return 'Điền đủ thứ, ca và ngày học đầu tiên.'
    }
    if (new Set(weeklySlots.map(({ weekday, shift }) => `${weekday}:${shift}`)).size !== weeklySlots.length) {
        return 'Có hai lịch học trùng thứ và ca. Chọn ca khác hoặc bỏ một lịch.'
    }
    const firstWeekday = new Date(`${firstDate}T00:00:00Z`).getUTCDay()
    if (!weeklySlots.some(slot => slot.weekday === firstWeekday)) {
        const days = [...new Set(weeklySlots.map(slot => classWeekdays[slot.weekday]))]
        return `Ngày học đầu tiên phải rơi vào ${days.join(' hoặc ')}.`
    }
    if (lastDate && lastDate < firstDate) return 'Ngày kết thúc phải cùng ngày hoặc sau ngày học đầu tiên.'
    return { weeklySlots, firstDate, lastDate }
}

/** Lịch tuần dùng chung cho Tạo lớp và Thêm buổi học. */
export function TeacherWeeklyScheduleFields({ minDate, slots, firstDate, onEdit }: {
    minDate: string
    /** Lịch điền sẵn; không có thì bắt đầu bằng một dòng trống. */
    slots?: WeeklySlot[]
    firstDate?: string
    onEdit: () => void
}) {
    const [rows, setRows] = useState<{ id: number; slot?: WeeklySlot }[]>(() =>
        slots?.length ? slots.map((slot, id) => ({ id, slot })) : [{ id: 0 }])
    const nextRow = useRef(rows.length)
    const container = useRef<HTMLDivElement>(null)

    function addRow() {
        const id = nextRow.current++
        setRows(current => [...current, { id }])
        onEdit()
        requestAnimationFrame(() => {
            const selects = container.current?.querySelectorAll<HTMLSelectElement>('[name="weekday"]')
            selects?.[selects.length - 1]?.focus()
        })
    }

    return (
        <fieldset>
            <legend>Lịch học hằng tuần</legend>
            <div className={styles.scheduleRows} ref={container}>
                {rows.map(({ id, slot }, index) => (
                    <div key={id} className={styles.scheduleRow} role="group" aria-label={`Lịch ${index + 1}`}>
                        <label>Thứ học<select name="weekday" required defaultValue={slot?.weekday ?? ''}>
                            <option value="" disabled>Chọn thứ</option>
                            {[1, 2, 3, 4, 5, 6, 0].map(day => <option key={day} value={day}>{classWeekdays[day]}</option>)}
                        </select></label>
                        <label>Ca học<select name="shift" required defaultValue={slot?.shift ?? ''}>
                            <option value="" disabled>Chọn ca</option>
                            {teachingShiftIds.map(shift => <option key={shift} value={shift}>{teachingShifts[shift].label} ({teachingShifts[shift].hours.join(' – ')})</option>)}
                        </select></label>
                        {rows.length > 1 && (
                            <button type="button" className={`${buttons.button} ${styles.removeSchedule}`} aria-label={`Bỏ lịch ${index + 1}`} onClick={() => {
                                setRows(current => current.filter(row => row.id !== id))
                                onEdit()
                            }}><Trash2 size={16} aria-hidden="true" /></button>
                        )}
                    </div>
                ))}
                <button className={buttons.button} type="button" onClick={addRow}><Plus size={16} aria-hidden="true" />Thêm lịch học</button>
            </div>
            <div className={styles.fieldGrid}>
                <label>Ngày học đầu tiên<DateInput name="firstDate" label="Ngày học đầu tiên" required min={minDate} max={scheduleHorizon()} defaultValue={firstDate} /></label>
                <label>Ngày kết thúc (tùy chọn)<DateInput name="lastDate" label="Ngày kết thúc" min={minDate} max={scheduleHorizon()} /></label>
            </div>
            <p className={styles.help}>Chọn ngày kết thúc để lặp lịch hằng tuần. Nếu bỏ trống, mỗi lịch chỉ tạo một buổi.</p>
        </fieldset>
    )
}
