import { Settings } from 'lucide-react'
import { isAxiosError } from 'axios'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import buttons from '../../components/TeacherClassesPage.module.css'
import styles from '../../create/components/TeacherCreateClassDialog.module.css'
import { endTeacherClass, updateTeacherClass, type ClassOverview, type EndClassResult } from '../services/teacherClassesService'

export function TeacherClassSettingsDialog({ classroom, onSaved, onEnded }: {
    classroom: ClassOverview
    onSaved: () => void
    onEnded: (result: EndClassResult) => void
}) {
    const [error, setError] = useState('')
    const [busy, setBusy] = useState(false)
    const [confirmingEnd, setConfirmingEnd] = useState(false)
    const [previous, setPrevious] = useState<{ title: string; capacity: number }>()
    const [titleDraft, setTitleDraft] = useState('')
    const [capacityDraft, setCapacityDraft] = useState('')
    const dialog = useRef<HTMLDialogElement>(null)
    const saving = useRef(false)
    const opened = previous !== undefined
    const changed = previous && (previous.title !== classroom.name || previous.capacity !== classroom.capacity)

    useEffect(() => {
        if (opened) dialog.current?.showModal()
    }, [opened])

    function open() {
        setTitleDraft(classroom.name)
        setCapacityDraft(String(classroom.capacity))
        setPrevious({ title: classroom.name, capacity: classroom.capacity })
    }

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (saving.current || !previous) return
        const title = titleDraft.trim()
        const capacity = Number(capacityDraft)
        if (!title || !Number.isSafeInteger(capacity) || capacity < 1) {
            setError('Nhập tên lớp và sĩ số tối đa từ 1 trở lên.')
            return
        }
        saving.current = true
        setBusy(true)
        try {
            await updateTeacherClass(classroom.id, { title, capacity }, previous)
            dialog.current?.close()
            onSaved()
        } catch (failure) {
            const detail = isAxiosError(failure) ? failure.response?.data?.detail : null
            setError(typeof detail === 'string' ? detail : 'Chưa lưu được. Kiểm tra kết nối rồi thử lại.')
        } finally {
            saving.current = false
            setBusy(false)
        }
    }

    async function endClass() {
        if (saving.current) return
        saving.current = true
        setBusy(true)
        setError('')
        try {
            const result = await endTeacherClass(classroom.id)
            dialog.current?.close()
            onEnded(result)
        } catch (failure) {
            const detail = isAxiosError(failure) ? failure.response?.data?.detail : null
            setError(typeof detail === 'string' ? detail : 'Chưa xác nhận được kết quả. Kiểm tra kết nối rồi thử lại.')
        } finally {
            saving.current = false
            setBusy(false)
        }
    }

    return (<>
        <button type="button" className={buttons.button} disabled={classroom.status === 'ended'}
            title={classroom.status === 'ended' ? 'Lớp đã kết thúc' : undefined} onClick={open}>
            <Settings size={16} aria-hidden="true" />Cài đặt lớp
        </button>
        <dialog className={styles.dialog} ref={dialog} aria-labelledby="teacher-class-settings-title" onCancel={event => {
            if (saving.current) event.preventDefault()
        }} onClose={() => { setPrevious(undefined); setError(''); setConfirmingEnd(false) }}>
            <header className={styles.dialogHead}>
                <span className={styles.dialogIcon}><Settings size={26} aria-hidden="true" /></span>
                <div><h2 id="teacher-class-settings-title">{confirmingEnd ? `Kết thúc ${classroom.name}?` : 'Cài đặt lớp'}</h2><p>Khối {classroom.grade} · Đang có {classroom.students} học sinh</p></div>
            </header>
            {confirmingEnd ? <>
                <div className={styles.fields}>
                    <ul className={styles.endNotes}>
                        <li>Các buổi chưa học bị hủy khỏi lịch của cô và học sinh.</li>
                        <li>{classroom.students} học sinh của lớp {classroom.grade === 12 ? 'chuyển sang Đã học xong' : 'về Chưa xếp lớp'}. Tài khoản vẫn dùng bình thường.</li>
                        <li>Học sinh lớp khác đang đổi buổi sang lớp này được trả về buổi gốc.</li>
                        <li>Điểm danh, điểm số và danh sách lớp được giữ để xem lại.</li>
                        <li><strong>Không hoàn tác được.</strong></li>
                    </ul>
                    {error && <p className={styles.error} role="alert">{error}</p>}
                </div>
                <footer className={styles.dialogFooter}>
                    <button type="button" autoFocus disabled={busy} className={buttons.button} onClick={() => { setError(''); setConfirmingEnd(false) }}>Quay lại</button>
                    <button type="button" disabled={busy} className={`${buttons.button} ${buttons.danger}`} onClick={endClass}>{busy ? 'Đang kết thúc…' : 'Xác nhận kết thúc lớp'}</button>
                </footer>
            </> :
            <form onSubmit={submit} onChange={() => setError('')}>
                <div className={styles.fields} inert={busy}>
                    <fieldset>
                        <legend>Thông tin lớp</legend>
                        <div className={styles.fieldGrid}>
                            <label>Tên lớp<input name="title" required maxLength={60} value={titleDraft}
                                onChange={event => setTitleDraft(event.target.value)} /></label>
                            <label>Sĩ số tối đa<input name="capacity" type="number" required min={Math.max(1, classroom.students)}
                                max={2147483647} value={capacityDraft}
                                onChange={event => setCapacityDraft(event.target.value)} /></label>
                        </div>
                    </fieldset>
                    {changed && <p className={styles.error} role="status">Tên lớp hoặc sĩ số đã được cập nhật ở phiên khác. Bản nháp vẫn ở đây. Mở lại Cài đặt lớp để lấy dữ liệu mới nhất.</p>}
                    {error && <p className={styles.error} role="alert">{error}</p>}
                </div>
                <footer className={styles.dialogFooter}>
                    <button type="button" disabled={busy} className={`${buttons.button} ${styles.endClass}`} onClick={() => { setError(''); setConfirmingEnd(true) }}>Kết thúc lớp</button>
                    <button type="button" disabled={busy} className={buttons.button} onClick={() => dialog.current?.close()}>Hủy</button>
                    <button type="submit" disabled={busy} className={`${buttons.button} ${buttons.primary}`}>{busy ? 'Đang lưu…' : 'Lưu'}</button>
                </footer>
            </form>}
        </dialog>
    </>)
}
