import { primaryButton, secondaryButton } from '../../../../../components/buttonClasses'
import { DateInput } from '../../../../../components/DateInput'
import { isAxiosError } from 'axios'
import { CalendarPlus } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { formatCenterDate, formatLocalTimeRange, getSessionShift, scheduleHorizon } from '../../../../../lib/date'
import { formatLessonDate, TeacherSessionDialog } from '../../../sessions/components/TeacherSessionDialog'
import { addMakeupSession } from '../../../sessions/makeup_session/services/makeupSessionService'
import type { TeacherSessionRecord } from '../../../sessions/types/teacherSessionTypes'
import { teachingShiftIds, teachingShifts, type TeachingShift } from '../../../sessions/types/teacherSessionTypes'
import styles from '../../../sessions/components/teacherSessionDialogClasses'

type Props = {
    lesson: TeacherSessionRecord
    /** Các buổi chưa diễn ra của lớp, để báo trước nếu phải xếp lại cho đúng thứ tự bài. */
    upcoming: TeacherSessionRecord[]
    onClose: () => void
    onSaved: (message: string) => void
}


/** Giống quy tắc backend: bài tuần nhỏ học trước, các buổi chưa diễn ra đổi khung cho nhau nếu cần. */
function lessonSlot(lesson: TeacherSessionRecord, upcoming: TeacherSessionRecord[], start: string, end: string) {
    const lessons = [...upcoming.filter(item => item.teachingWeek !== undefined), { ...lesson, startsAt: start, endsAt: end }]
    const slots = lessons.map(({ startsAt, endsAt }) => ({ startsAt, endsAt })).sort((a, b) => a.startsAt.localeCompare(b.startsAt))
    lessons.sort((a, b) => (a.teachingWeek ?? 0) - (b.teachingWeek ?? 0) || a.startsAt.localeCompare(b.startsAt))
    return slots[lessons.findIndex(item => item.id === lesson.id)]
}

export function TeacherMakeupSessionDialog({ lesson, upcoming, onClose, onSaved }: Props) {
    const today = formatCenterDate(new Date())
    const [date, setDate] = useState(today)
    const [shift, setShift] = useState<TeachingShift>(() => getSessionShift(lesson.startsAt))
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState('')
    const [start, end] = teachingShifts[shift].hours
    const slot = date ? lessonSlot(lesson, upcoming, `${date}T${start}:00`, `${date}T${end}:00`) : undefined
    const reordered = slot && slot.startsAt !== `${date}T${start}:00`

    async function save(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (saving) return
        setSaving(true)
        setError('')
        try {
            const result = await addMakeupSession(lesson.id, { date, shift })
            onSaved(`Đã xếp buổi bù cho Buổi ${lesson.teachingWeek}: ${formatLessonDate(result.starts_at.slice(0, 10))} · ${formatLocalTimeRange(result.starts_at, result.ends_at)}.`)
        } catch (failure) {
            const detail = isAxiosError<{ detail?: unknown }>(failure) ? failure.response?.data?.detail : undefined
            setError(typeof detail === 'string' ? detail : 'Chưa xác nhận được kết quả lưu. Vui lòng thử lại.')
        } finally {
            setSaving(false)
        }
    }

    return (
        <TeacherSessionDialog session={lesson} onClose={onClose} saving={saving} showClassDetails={false}>
            <form method="post" onSubmit={save} aria-labelledby="teacher-makeup-heading" aria-busy={saving}>
                <div className={styles['dialog-body']}>
                    <section className={`${styles['dialog-section']} ${styles['reschedule-section']}`}>
                        <div className={styles['reschedule-heading']}>
                            <h3 id="teacher-makeup-heading">Xếp buổi bù</h3>
                            <span className={styles['dialog-status']}>Buổi {lesson.teachingWeek} đã nghỉ</span>
                        </div>
                        <p className="text-sm text-slate-700">Buổi bù học bài: <strong>{lesson.topic}</strong></p>
                        <div className={styles['reschedule-date']}>
                            <label htmlFor="teacher-makeup-date">Ngày học bù</label>
                            <DateInput id="teacher-makeup-date" label="Ngày học bù" required min={today} max={scheduleHorizon()} value={date} onChange={setDate} />
                        </div>
                        <fieldset className={styles['reschedule-shifts']}>
                            <legend>Ca học bù</legend>
                            <div className={styles['reschedule-options']}>
                                {teachingShiftIds.map(option => (
                                    <label key={option} className={styles['reschedule-option']}>
                                        <input type="radio" name="makeupShift" value={option} checked={shift === option} onChange={() => setShift(option)} />
                                        <span><strong>Ca {teachingShifts[option].label.split(' · ')[1].toLowerCase()}</strong><small>{teachingShifts[option].hours.join(' – ')}</small></span>
                                    </label>
                                ))}
                            </div>
                        </fieldset>
                        {reordered && slot && (
                            <p role="status" className="text-sm text-[#8a5a00]">
                                Khung này muộn hơn bài sau của lớp. Để học đúng thứ tự, Buổi {lesson.teachingWeek} sẽ học vào{' '}
                                {formatLessonDate(slot.startsAt.slice(0, 10))} · {formatLocalTimeRange(slot.startsAt, slot.endsAt)}; các buổi sau đổi khung theo, buổi cuối sang khung bạn chọn.
                            </p>
                        )}
                        {error && <p role="alert" className="text-sm text-[#991b1b]">{error}</p>}
                    </section>
                </div>
                <footer className={`${styles['dialog-footer']} ${styles['reschedule-footer']}`}>
                    <button className={secondaryButton + ' me-auto'} type="button" disabled={saving} onClick={onClose}>Huỷ</button>
                    <button className={`${primaryButton} disabled:opacity-50`} type="submit" disabled={saving || !date}>
                        <CalendarPlus size={16} aria-hidden="true" />{saving ? 'Đang lưu…' : 'Xếp buổi bù'}
                    </button>
                </footer>
            </form>
        </TeacherSessionDialog>
    )
}
