import { TeacherAssistantAssignment } from '../../../schedule/shift_transfers/TeacherAssistantAssignment'
import { BookOpen } from 'lucide-react'
import { useRef, useState, type FormEvent, type RefObject } from 'react'
import { formatCenterDate } from '../../../../../lib/date'
import { classGrades, type ClassSetup } from '../types/classSetup'
import { readWeeklySchedule, TeacherWeeklyScheduleFields } from '../../components/TeacherWeeklyScheduleFields'
import buttons from '../../components/TeacherClassesPage.module.css'
import styles from './TeacherCreateClassDialog.module.css'

export function TeacherCreateClassDialog({ dialog, onCreate }: {
    dialog: RefObject<HTMLDialogElement | null>
    onCreate: (setup: ClassSetup) => Promise<string | undefined>
}) {
    const [error, setError] = useState('')
    // Đổi key để trả lịch học về một dòng trống khi đóng hộp.
    const [formKey, setFormKey] = useState(0)

    const [busy, setBusy] = useState(false)
    const saving = useRef(false)

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (saving.current) return
        const field = event.currentTarget.querySelector<HTMLInputElement | HTMLSelectElement>('input:invalid, select:invalid')
        if (field) {
            const messages: Record<string, string> = {
                assistant: 'Chọn trợ giảng phụ trách lớp.',
                title: 'Nhập tên lớp.',
                grade: 'Chọn khối.',
                capacity: 'Sĩ số tối đa phải là số nguyên từ 1 đến 2.147.483.647.',
                weekday: 'Chọn thứ học.',
                shift: 'Chọn ca học.',
                firstDate: 'Chọn ngày học đầu tiên từ hôm nay trở đi.',
                lastDate: 'Chọn ngày kết thúc hợp lệ từ hôm nay trở đi.',
            }
            setError(messages[field.name] ?? 'Kiểm tra lại thông tin lớp.')
            field.focus()
            field.scrollIntoView({ block: 'center' })
            return
        }
        const data = new FormData(event.currentTarget)
        const title = String(data.get('title') ?? '').trim()
        const grade = classGrades.find(value => String(value) === data.get('grade'))
        const capacity = Number(data.get('capacity'))
        if (!title || !grade || !Number.isSafeInteger(capacity) || capacity < 1) {
            setError('Điền thông tin lớp và lịch học trước khi tạo.')
            return
        }
        const schedule = readWeeklySchedule(data)
        if (typeof schedule === 'string') {
            setError(schedule)
            return
        }
        saving.current = true
        setBusy(true)
        try {
            const failure = await onCreate({ title, grade, capacity, assistantId: Number(data.get('assistant')), ...schedule })
            if (failure) setError(failure)
            else dialog.current?.close()
        } finally {
            saving.current = false
            setBusy(false)
        }
    }

    return (
        <dialog className={styles.dialog} ref={dialog} aria-labelledby="teacher-create-class-title" onCancel={e => {
            if (saving.current) e.preventDefault()
        }} onClose={() => {
            dialog.current?.querySelector('form')?.reset()
            setError('')
            setFormKey(value => value + 1)
        }}>
            <header className={styles.dialogHead}>
                <span className={styles.dialogIcon}><BookOpen size={26} aria-hidden="true" /></span>
                <div><h2 id="teacher-create-class-title">Tạo lớp học</h2><p>Lịch học sẽ được tạo theo thứ và ca đã chọn.</p></div>
            </header>
            <form noValidate onSubmit={submit} onChange={() => setError('')}>
                <div className={styles.fields} inert={busy}>
                    <p className={styles.help}>Các trường đều bắt buộc, trừ ngày kết thúc.</p>
                    <fieldset>
                        <legend>Thông tin lớp</legend>
                        <div className={styles.fieldGrid}>
                            <label>Tên lớp<input name="title" required pattern=".*\S.*" maxLength={60} placeholder="12D" /></label>
                            <label>Khối<select name="grade" required>{classGrades.map(grade => <option key={grade}>{grade}</option>)}</select></label>
                            <label>Sĩ số tối đa<input name="capacity" type="number" required min={1} max={2147483647} defaultValue={85} /></label>
                        </div>
                        <TeacherAssistantAssignment />
                    </fieldset>
                    <TeacherWeeklyScheduleFields key={formKey} minDate={formatCenterDate(new Date())} onEdit={() => setError('')} />
                    {error && <p className={`${styles.error} sticky bottom-0 z-10 rounded-lg bg-rose-50 p-2`} role="alert">{error}</p>}
                </div>
                <footer className={styles.dialogFooter}>
                    <button type="button" disabled={busy} className={buttons.button} onClick={() => dialog.current?.close()}>Hủy</button>
                    <button type="submit" disabled={busy} className={`${buttons.button} ${buttons.primary}`}>{busy ? 'Đang tạo…' : 'Tạo lớp'}</button>
                </footer>
            </form>
        </dialog>
    )
}
