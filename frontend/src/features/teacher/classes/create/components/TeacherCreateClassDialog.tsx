import { BookOpen, Plus, Trash2 } from 'lucide-react'
import { useRef, useState, type FormEvent, type RefObject } from 'react'
import { formatCenterDate } from '../../../../../lib/date'
import { teachingShiftIds, teachingShifts } from '../../../sessions/types/teacherSessionTypes'
import { classGrades, classWeekdays, type ClassSetup } from '../types/classSetup'
import buttons from '../../components/TeacherClassesPage.module.css'
import styles from './TeacherCreateClassDialog.module.css'

export function TeacherCreateClassDialog({ dialog, onCreate }: {
    dialog: RefObject<HTMLDialogElement | null>
    onCreate: (setup: ClassSetup) => string | undefined
}) {
    const [error, setError] = useState('')
    const [scheduleRows, setScheduleRows] = useState([0])
    const nextRow = useRef(1)

    function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        const data = new FormData(event.currentTarget)
        const title = String(data.get('title') ?? '').trim()
        const grade = classGrades.find(value => String(value) === data.get('grade'))
        const capacity = Number(data.get('capacity'))
        const weeklySlots = scheduleRows.flatMap(row => {
            const day = data.get(`weekday-${row}`)
            const weekday = Number(day)
            const shift = teachingShiftIds.find(value => value === data.get(`shift-${row}`))
            return day !== '' && day !== null && classWeekdays[weekday] && shift ? [{ weekday, shift }] : []
        })
        const firstDate = String(data.get('firstDate') ?? '')
        const lastDate = String(data.get('lastDate') ?? '')
        if (!title || !grade || weeklySlots.length !== scheduleRows.length || !firstDate || !Number.isSafeInteger(capacity) || capacity < 1) {
            setError('Điền thông tin lớp và lịch học trước khi tạo.')
            return
        }
        if (new Set(weeklySlots.map(({ weekday, shift }) => `${weekday}:${shift}`)).size !== weeklySlots.length) {
            setError('Có hai lịch học trùng thứ và ca. Chọn ca khác hoặc bỏ một lịch.')
            return
        }
        const firstWeekday = new Date(`${firstDate}T00:00:00Z`).getUTCDay()
        if (!weeklySlots.some(slot => slot.weekday === firstWeekday)) {
            const days = [...new Set(weeklySlots.map(slot => classWeekdays[slot.weekday]))]
            setError(`Ngày học đầu tiên phải rơi vào ${days.join(' hoặc ')}.`)
            return
        }
        if (lastDate && lastDate < firstDate) {
            setError('Ngày kết thúc phải cùng ngày hoặc sau ngày học đầu tiên.')
            return
        }
        const failure = onCreate({ title, grade, capacity, weeklySlots, firstDate, lastDate })
        if (failure) setError(failure)
        else dialog.current?.close()
    }

    return (
        <dialog className={styles.dialog} ref={dialog} aria-labelledby="teacher-create-class-title" onClose={() => {
            dialog.current?.querySelector('form')?.reset()
            setError('')
            setScheduleRows([0])
            nextRow.current = 1
        }}>
            <header className={styles.dialogHead}>
                <span className={styles.dialogIcon}><BookOpen size={26} aria-hidden="true" /></span>
                <div><h2 id="teacher-create-class-title">Tạo lớp học</h2><p>Thiết lập lớp và lịch học trong bản xem thử</p></div>
            </header>
            <form onSubmit={submit} onChange={() => setError('')}>
                <div className={styles.fields}>
                    <p className={styles.help}>Các trường đều bắt buộc, trừ ngày kết thúc.</p>
                    <fieldset>
                        <legend>Thông tin lớp</legend>
                        <div className={styles.fieldGrid}>
                            <label>Tên lớp<input name="title" required maxLength={60} placeholder="12D" /></label>
                            <label>Khối<select name="grade" required>{classGrades.map(grade => <option key={grade}>{grade}</option>)}</select></label>
                            <label>Sĩ số tối đa<input name="capacity" type="number" required min={1} max={2147483647} defaultValue={85} /></label>
                        </div>
                    </fieldset>
                    <fieldset>
                        <legend>Lịch học hằng tuần</legend>
                        <div className={styles.scheduleRows}>
                            {scheduleRows.map((row, index) => (
                                <div key={row} className={styles.scheduleRow} role="group" aria-label={`Lịch ${index + 1}`}>
                                    <label>Thứ học<select name={`weekday-${row}`} required defaultValue="">
                                        <option value="" disabled>Chọn thứ</option>
                                        {[1, 2, 3, 4, 5, 6, 0].map(day => <option key={day} value={day}>{classWeekdays[day]}</option>)}
                                    </select></label>
                                    <label>Ca học<select name={`shift-${row}`} required defaultValue="">
                                        <option value="" disabled>Chọn ca</option>
                                        {teachingShiftIds.map(id => <option key={id} value={id}>{teachingShifts[id].label} ({teachingShifts[id].hours.join(' – ')})</option>)}
                                    </select></label>
                                    {scheduleRows.length > 1 && (
                                        <button type="button" className={`${buttons.button} ${styles.removeSchedule}`} aria-label={`Bỏ lịch ${index + 1}`} onClick={() => {
                                            setScheduleRows(current => current.filter(value => value !== row))
                                            setError('')
                                        }}><Trash2 size={16} aria-hidden="true" /></button>
                                    )}
                                </div>
                            ))}
                            <button className={buttons.button} type="button" onClick={() => {
                                const id = nextRow.current++
                                setScheduleRows(current => [...current, id])
                                setError('')
                                requestAnimationFrame(() => dialog.current?.querySelector<HTMLSelectElement>(`[name="weekday-${id}"]`)?.focus())
                            }}><Plus size={16} aria-hidden="true" />Thêm lịch học</button>
                        </div>
                        <div className={styles.fieldGrid}>
                            <label>Ngày học đầu tiên<input name="firstDate" type="date" required min={formatCenterDate(new Date())} max="9999-12-31" /></label>
                            <label>Ngày kết thúc (tùy chọn)<input name="lastDate" type="date" min={formatCenterDate(new Date())} max="9999-12-31" aria-describedby="teacher-create-class-end-help" /></label>
                        </div>
                        <p id="teacher-create-class-end-help" className={styles.help}>Nếu để trống ngày kết thúc, bản xem thử chỉ tạo buổi đầu của mỗi lịch.</p>
                    </fieldset>
                    {error && <p className={styles.error} role="alert">{error}</p>}
                </div>
                <footer className={styles.dialogFooter}>
                    <button type="button" className={buttons.button} onClick={() => dialog.current?.close()}>Hủy</button>
                    <button type="submit" className={`${buttons.button} ${buttons.primary}`}>Tạo lớp</button>
                </footer>
            </form>
        </dialog>
    )
}
