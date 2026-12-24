import { TeacherAssistantSelect } from '../../../schedule/shift_transfers/TeacherAssistantSelect'
import { TeacherWeeklyEditor } from '../../components/TeacherWeeklyEditor'
import ui from '../../components/teacherWeeklyEditorClasses'
import { Settings } from 'lucide-react'
import { isAxiosError } from 'axios'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { loadAssignment } from '../../../schedule/shift_transfers/shiftService'
import buttons from '../../components/teacherClassesPageClasses'
import styles from '../../create/components/teacherCreateClassDialogClasses'
import { TeacherEndClass } from './TeacherEndClass'
import { updateTeacherClass, type ClassOverview, type EndClassResult } from '../services/teacherClassesService'

export function TeacherClassSettingsDialog({ classroom, canAssign, onSaved, onEnded }: {
    classroom: ClassOverview
    /** Chỉ giáo viên đổi trợ giảng phụ trách; trợ giảng không tải danh sách phân công. */
    canAssign: boolean
    onSaved: () => void
    onEnded: (result: EndClassResult) => void
}) {
    const [error, setError] = useState('')
    const [busy, setBusy] = useState(false)
    const [weekly, setWeekly] = useState(false)
    // Giữ trình sửa lịch đã mở để chuyển tab không mất bản nháp chưa lưu.
    const [weeklyOpened, setWeeklyOpened] = useState(false)
    const [confirmingEnd, setConfirmingEnd] = useState(false)
    const [previous, setPrevious] = useState<{ title: string; capacity: number }>()
    const [titleDraft, setTitleDraft] = useState('')
    const [capacityDraft, setCapacityDraft] = useState('')
    const [gradeDraft, setGradeDraft] = useState('')
    const dialog = useRef<HTMLDialogElement>(null)
    const saving = useRef(false)
    const opened = previous !== undefined
    const [assignment, setAssignment] = useState<Awaited<ReturnType<typeof loadAssignment>> | null>()
    const [assistant, setAssistant] = useState('')
    useEffect(() => {
        if (!opened || !canAssign) return
        const controller = new AbortController()
        loadAssignment(String(classroom.id), controller.signal).then(data => {
            if (!controller.signal.aborted) {
                setAssignment(data)
                setAssistant(String(data.current ?? ''))
            }
        }).catch(() => { if (!controller.signal.aborted) setAssignment(null) })
        return () => controller.abort()
    }, [opened, canAssign, classroom.id])
    const changed = previous && (previous.title !== classroom.name || previous.capacity !== classroom.capacity)

    useEffect(() => {
        if (opened) dialog.current?.showModal()
    }, [opened])

    function open() {
        setWeekly(false)
        setWeeklyOpened(false)
        setAssignment(undefined)
        setAssistant('')
        setTitleDraft(classroom.name)
        setCapacityDraft(String(classroom.capacity))
        setGradeDraft(String(classroom.grade))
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
            const change = assignment && assistant && Number(assistant) !== assignment.current
                ? { assistant_id: Number(assistant), previous_assistant_id: assignment.current } : {}
            // Lát 4.2: đổi khối chỉ gửi khi cô chọn khối khác; máy chủ chặn nếu lớp đã có học sinh.
            const regrade = Number(gradeDraft) !== classroom.grade ? { grade: Number(gradeDraft), previous_grade: classroom.grade } : {}
            await updateTeacherClass(classroom.id, { title, capacity, ...change, ...regrade }, previous)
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

    return (<>
        <button type="button" className={buttons.button} disabled={classroom.status === 'ended'}
            title={classroom.status === 'ended' ? 'Lớp đã kết thúc' : undefined} onClick={open}>
            <Settings size={16} aria-hidden="true" />Cài đặt lớp
        </button>
        <dialog className={styles.dialog} ref={dialog} aria-labelledby="teacher-class-settings-title" onCancel={event => {
            if (saving.current) event.preventDefault()
        }} onClose={() => { setPrevious(undefined); setError(''); setConfirmingEnd(false) }}>
            {confirmingEnd && opened ? <TeacherEndClass id={classroom.id}
                onBusy={value => { saving.current = value; setBusy(value) }}
                onBack={() => setConfirmingEnd(false)}
                onEnded={result => { dialog.current?.close(); onEnded(result) }} /> : <>
            <header className={styles.dialogHead}>
                <span className={styles.dialogIcon}><Settings size={26} aria-hidden="true" /></span>
                <div><h2 id="teacher-class-settings-title">Cài đặt lớp</h2><p>Khối {classroom.grade} · Đang có {classroom.students} học sinh</p></div>
            </header>
            <div className={ui.tabs}>
                <button type="button" disabled={busy} aria-pressed={!weekly} onClick={() => setWeekly(false)}>Thông tin lớp</button>
                <button type="button" disabled={busy} aria-pressed={weekly} onClick={() => { setWeekly(true); setWeeklyOpened(true) }}>Lịch học hằng tuần</button>
            </div>
            {weeklyOpened && opened && <div className="contents" hidden={!weekly}>
                <TeacherWeeklyEditor key={classroom.id} id={classroom.id}
                    onClose={() => dialog.current?.close()} onBusy={value => { saving.current = value; setBusy(value) }}
                    onSaved={() => { dialog.current?.close(); onSaved() }} />
            </div>}
            <form hidden={weekly} onSubmit={submit} onChange={() => setError('')}>
                <div className={styles.fields} inert={busy}>
                    <fieldset>
                        <legend>Thông tin lớp</legend>
                        <div className={styles.fieldGrid}>
                            <label>Tên lớp<input name="title" required maxLength={60} value={titleDraft}
                                onChange={event => setTitleDraft(event.target.value)} /></label>
                            <label>Sĩ số tối đa<input name="capacity" type="number" required min={Math.max(1, classroom.students)}
                                max={2147483647} value={capacityDraft}
                                onChange={event => setCapacityDraft(event.target.value)} /></label>
                            <label style={{ gridColumn: '1 / -1' }}>Khối
                                <select value={gradeDraft} disabled={classroom.students > 0} onChange={event => setGradeDraft(event.target.value)}>
                                    {[10, 11, 12].map(grade => <option key={grade} value={grade}>Khối {grade}</option>)}
                                </select>
                                <small className="font-medium text-slate-600">{classroom.students > 0
                                    ? 'Lớp đã có học sinh nên không đổi khối. Tạo nhầm khối thì tạo lớp mới đúng khối.'
                                    : 'Chỉ đổi khi tạo nhầm khối. Lớp chưa có học sinh và chưa học buổi nào mới đổi được.'}</small>
                            </label>
                            {canAssign && <label style={{ gridColumn: '1 / -1' }}>Trợ giảng phụ trách
                                <TeacherAssistantSelect value={assistant} disabled={!assignment} onChange={event => setAssistant(event.target.value)}
                                    staff={Object.entries(assignment?.staff ?? {})}
                                    placeholder={assignment === undefined ? 'Đang tải…' : assignment === null ? 'Không tải được phân công' : 'Chưa phân công'} />
                                <small className="font-medium text-slate-600">Áp dụng cho các buổi sắp tới chưa có phân công riêng.</small>
                            </label>}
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
            </form>
            </>}
        </dialog>
    </>)
}
