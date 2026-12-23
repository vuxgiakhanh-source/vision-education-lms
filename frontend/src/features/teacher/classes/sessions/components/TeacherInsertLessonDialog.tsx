import { isAxiosError } from 'axios'
import { TeacherWeeklyEditor } from '../../components/TeacherWeeklyEditor'
import ui from '../../components/TeacherWeeklyEditor.module.css'
import { CalendarPlus } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { formatDayMonthYear } from '../../../../../lib/date'
import { teachingShifts, type TeachingSlot } from '../../../sessions/types/teacherSessionTypes'
import buttons from '../../components/TeacherClassesPage.module.css'
import styles from '../../create/components/TeacherCreateClassDialog.module.css'
import { getSlotOptions, insertClassLesson, type SlotOption } from '../../overview/services/teacherClassesService'

function errorMessage(error: unknown, fallback: string) {
    const detail = isAxiosError(error) && error.response?.data?.detail
    return typeof detail === 'string' ? detail : fallback
}

export function TeacherInsertLessonDialog({ slot, onClose, onAdded }: {
    slot: TeachingSlot
    onClose: () => void
    onAdded: (message: string) => void
}) {
    const dialog = useRef<HTMLDialogElement>(null)
    const saving = useRef(false)
    const requests = useRef(new Map<string, string>())
    const [repeat, setRepeat] = useState(false)
    const [busy, setBusy] = useState(false)
    const [options, setOptions] = useState<SlotOption[]>()
    const [id, setId] = useState(0)
    const [error, setError] = useState('')
    const selected = options?.find(row => row.id === id)
    const shift = teachingShifts[slot.shift]
    const weekday = ['Chủ nhật', 'Thứ hai', 'Thứ ba', 'Thứ tư', 'Thứ năm', 'Thứ sáu', 'Thứ bảy'][new Date(slot.date).getUTCDay()]

    useEffect(() => {
        dialog.current?.showModal()
        const controller = new AbortController()
        getSlotOptions(slot, controller.signal).then(rows => {
            if (!controller.signal.aborted) setOptions(rows)
        }).catch(reason => {
            if (!controller.signal.aborted) setError(errorMessage(reason, 'Không tải được danh sách lớp. Hãy mở lại ca này.'))
        })
        return () => controller.abort()
    }, [slot])

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (repeat || saving.current || !selected) return
        saving.current = true
        setBusy(true)
        setError('')
        try {
            const added = await insertClassLesson(slot, selected, requests.current)
            onAdded(added ? `Đã thêm Tuần ${selected.week} cho lớp ${selected.name}.` : 'Buổi này đã có trong lịch.')
        } catch (reason) {
            setError(errorMessage(reason, 'Chưa xác nhận được kết quả. Kiểm tra lịch trước khi thử lại.'))
            saving.current = false
            setBusy(false)
        }
    }

    return <dialog ref={dialog} className={styles.dialog} style={{inlineSize: 'min(460px, 94vw)'}}
        aria-labelledby="insert-lesson-title" onClose={onClose} onCancel={e => { if (saving.current) e.preventDefault() }}>
        <header className={styles.dialogHead}>
            <span className={styles.dialogIcon}><CalendarPlus size={26} aria-hidden="true"/></span>
            <div><h2 id="insert-lesson-title">Thêm buổi học</h2>
                <p>{weekday}, {formatDayMonthYear(slot.date)} · {shift.label.split(' · ')[0]} · {shift.hours.join(' – ')}</p>
            </div>
        </header>
        <form onSubmit={submit}>
            <div className={styles.fields}>
                <label>Lớp học
                    <select required disabled={busy || !options?.length} value={id || ''} onChange={e => {
                        setId(Number(e.target.value))
                        setError('')
                    }}>
                        <option value="">{!options && !error ? 'Đang tải…' : options?.length === 0 ? 'Không có lớp đang mở' : 'Chọn lớp'}</option>
                        {options?.map(row => <option key={row.id} value={row.id}>{row.name} · Khối {row.grade}</option>)}
                    </select>
                </label>
                {selected && <div style={{ fontSize: '.87rem', fontWeight: 700 }}>Tần suất
                    <div className={ui.toggle}>{['Chỉ buổi này', 'Lặp lại hằng tuần'].map((label, i) =>
                        <button key={label} type="button" disabled={busy} aria-pressed={repeat === !!i}
                            onClick={() => { setRepeat(!!i); setError('') }}>{label}</button>)}</div>
                </div>}
                {selected && !repeat && <p className={styles.help}>Buổi mới sẽ là <strong>Tuần {selected.week}</strong>.
                    {selected.shifts_later ? ' Các buổi sau tăng một số, ngày giờ giữ nguyên.' : ' Chỉ thêm buổi này.'}</p>}
                {error && <p className={styles.error} role="alert">{error}</p>}
            </div>
            {selected && repeat ? <TeacherWeeklyEditor key={id} id={id} slot={slot} onSaved={onAdded}
                onClose={onClose} onBusy={value => { saving.current = value; setBusy(value) }} /> : <footer className={styles.dialogFooter}>
                <button type="button" disabled={busy} className={buttons.button} onClick={onClose}>Hủy</button>
                <button type="submit" disabled={busy || !selected} className={buttons.button + ' ' + buttons.primary}>
                    {busy ? 'Đang thêm…' : 'Thêm buổi'}
                </button>
            </footer>}
        </form>
    </dialog>
}
