import { isAxiosError } from 'axios'
import { GraduationCap } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { formatDayMonthYear } from '../../../../../lib/date'
import { searchText } from '../../../../../lib/text'
import buttons from '../../components/TeacherClassesPage.module.css'
import styles from '../../create/components/TeacherCreateClassDialog.module.css'
import { getPromotionStudents, promoteStudents, undoPromotion, type PromotionStudent } from '../services/promotionService'
import layout from './TeacherPromotionDialog.module.css'

function statusText(student: PromotionStudent) {
    if (student.status === 'in_class') return 'Còn trong lớp'
    if (student.status === 'promoted') return `Đã lên Khối ${student.grade} ngày ${formatDayMonthYear((student.promoted_at ?? '').slice(0, 10))}`
    return 'Có thể chuyển'
}

export function TeacherPromotionDialog({ onClose, onPromoted }: { onClose: () => void; onPromoted: (message: string) => void }) {
    const dialog = useRef<HTMLDialogElement>(null)
    const saving = useRef(false)
    const [students, setStudents] = useState<PromotionStudent[]>()
    // Khối 11 trước: lên 12 xong rồi mới tới khối 10, đúng thứ tự cô dọn lớp cuối năm.
    const [grade, setGrade] = useState(11)
    const [query, setQuery] = useState('')
    const [selected, setSelected] = useState<ReadonlySet<number>>(new Set())
    const [confirming, setConfirming] = useState(false)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const [revision, setRevision] = useState(0)

    useEffect(() => { dialog.current?.showModal() }, [])
    useEffect(() => {
        const controller = new AbortController()
        getPromotionStudents(controller.signal).then(result => {
            if (!controller.signal.aborted) setStudents(result)
        }).catch(() => {
            if (!controller.signal.aborted) setError('Không tải được danh sách học sinh.')
        })
        return () => controller.abort()
    }, [revision])

    // Em vừa chuyển hiện ở danh sách khối cũ, để cô thấy và hoàn tác ngay chỗ vừa bấm nhầm.
    const inGrade = (students ?? []).filter(student => (student.status === 'promoted' ? student.grade - 1 : student.grade) === grade)
    const visible = inGrade.filter(student => searchText(`${student.full_name} ${student.phone_number}`).includes(searchText(query)))
    const ready = visible.filter(student => student.status === 'ready')
    const chosen = inGrade.filter(student => selected.has(student.student_id))
    const inClass = inGrade.filter(student => student.status === 'in_class').length
    const undoable = visible.filter(student => student.can_undo)
    const allChosen = ready.length > 0 && ready.every(student => selected.has(student.student_id))

    function toggle(ids: number[], on: boolean) {
        setSelected(current => {
            const next = new Set(current)
            for (const id of ids) {
                if (on) next.add(id)
                else next.delete(id)
            }
            return next
        })
    }

    function reload() {
        setStudents(undefined)
        setSelected(new Set())
        setConfirming(false)
        setError('')
        setRevision(value => value + 1)
    }

    function back() {
        if (!confirming) return dialog.current?.close()
        setError('')
        setConfirming(false)
    }

    async function promote() {
        if (saving.current || !chosen.length) return
        saving.current = true
        setBusy(true)
        setError('')
        try {
            const count = await promoteStudents(chosen)
            dialog.current?.close()
            onPromoted(`Đã chuyển ${count} học sinh lên Khối ${grade + 1}. Các em đang ở trạng thái Chưa xếp lớp.`)
        } catch (failure) {
            const detail = isAxiosError(failure) ? failure.response?.data?.detail : null
            setError(typeof detail === 'string' ? detail : 'Chưa xác nhận được kết quả. Tải lại danh sách để kiểm tra.')
        } finally {
            saving.current = false
            setBusy(false)
        }
    }

    async function undo(list: PromotionStudent[]) {
        if (saving.current || !list.length) return
        const who = list.length === 1 ? list[0].full_name : `${list.length} học sinh`
        if (!window.confirm(`Đưa ${who} về lại Khối ${grade}? Dùng khi vừa chuyển khối nhầm.`)) return
        saving.current = true
        setBusy(true)
        setError('')
        try {
            const count = await undoPromotion(list)
            reload()
            onPromoted(`Đã đưa ${count} học sinh về lại Khối ${grade}.`)
        } catch (failure) {
            const detail = isAxiosError(failure) ? failure.response?.data?.detail : null
            setError(typeof detail === 'string' ? detail : 'Chưa xác nhận được kết quả. Tải lại danh sách để kiểm tra.')
        } finally {
            saving.current = false
            setBusy(false)
        }
    }

    return (
        <dialog ref={dialog} className={styles.dialog} aria-labelledby="teacher-promotion-title" onClose={onClose}
            onCancel={event => { if (saving.current) event.preventDefault() }}>
            <header className={styles.dialogHead}>
                <span className={styles.dialogIcon}><GraduationCap size={26} aria-hidden="true" /></span>
                <div>
                    <h2 id="teacher-promotion-title">{confirming ? `Chuyển ${chosen.length} học sinh lên Khối ${grade + 1}?` : 'Chuyển khối năm học mới'}</h2>
                    <p>Khối 12 không chuyển khối. Dùng Kết thúc lớp khi các em học xong.</p>
                </div>
            </header>
            <div className={styles.fields}>
                {confirming ? (
                    <ul className={styles.endNotes}>
                        <li>Các em lên Khối {grade + 1} và bắt đầu từ buổi 1 của khối mới.</li>
                        <li>Điểm danh và điểm số của khối cũ được giữ lại.</li>
                        <li>Sau khi chuyển, xếp lớp mới cho các em ở tab Học sinh của lớp.</li>
                    </ul>
                ) : !students ? !error && <p role="status">Đang tải danh sách…</p> : (
                    <>
                        <div className={styles.fieldGrid}>
                            <label>Khối hiện tại<select value={grade} onChange={event => { setGrade(Number(event.target.value)); setSelected(new Set()) }}>
                                <option value={11}>Khối 11 lên 12</option>
                                <option value={10}>Khối 10 lên 11</option>
                            </select></label>
                            <label>Tìm học sinh<input type="search" placeholder="Tên hoặc SĐT" value={query} onChange={event => setQuery(event.target.value)} /></label>
                        </div>
                        {inClass > 0 && <p className={styles.help}>{inClass} em còn trong lớp. Kết thúc lớp hoặc cho các em rời lớp trước khi chuyển.</p>}
                        <label className={`${layout.row} ${layout.selectAll}`}>
                            <input type="checkbox" checked={allChosen} disabled={!ready.length}
                                onChange={event => toggle(ready.map(student => student.student_id), event.target.checked)} />
                            <span>Chọn tất cả em có thể chuyển ({ready.length})</span>
                            {undoable.length > 1 && <button type="button" className={layout.undo} disabled={busy}
                                onClick={event => { event.preventDefault(); void undo(undoable) }}>Hoàn tác {undoable.length} em vừa chuyển</button>}
                        </label>
                        <ul className={layout.list} aria-label={`Học sinh Khối ${grade}`}>
                            {visible.map(student => (
                                <li key={student.student_id}>
                                    <label className={layout.row}>
                                        <input type="checkbox" disabled={student.status !== 'ready'} checked={selected.has(student.student_id)}
                                            onChange={event => toggle([student.student_id], event.target.checked)} />
                                        <span>{student.full_name}<small>{student.phone_number}</small></span>
                                        <small>{statusText(student)}</small>
                                        {student.can_undo && <button type="button" className={layout.undo} disabled={busy}
                                            aria-label={`Hoàn tác chuyển khối của ${student.full_name}`}
                                            onClick={event => { event.preventDefault(); void undo([student]) }}>Hoàn tác</button>}
                                    </label>
                                </li>
                            ))}
                            {!visible.length && <li className={styles.help}>Không có học sinh phù hợp.</li>}
                        </ul>
                    </>
                )}
                {error && <p className={styles.error} role="alert">{error}{' '}
                    <button type="button" className="underline" disabled={busy} onClick={reload}>Tải lại danh sách</button>
                </p>}
            </div>
            <footer className={styles.dialogFooter}>
                <button type="button" className={buttons.button} disabled={busy} onClick={back}>{confirming ? 'Quay lại' : 'Hủy'}</button>
                {confirming
                    ? <button type="button" className={`${buttons.button} ${buttons.primary}`} disabled={busy || Boolean(error)} onClick={promote}>{busy ? 'Đang chuyển…' : 'Xác nhận chuyển khối'}</button>
                    : <button type="button" className={`${buttons.button} ${buttons.primary}`} disabled={!chosen.length || Boolean(error)} onClick={() => setConfirming(true)}>Tiếp tục ({chosen.length})</button>}
            </footer>
        </dialog>
    )
}
