import { useEffect, useRef, useState, type FormEvent } from 'react'
import buttons from '../../components/TeacherClassesPage.module.css'
import styles from '../../create/components/TeacherCreateClassDialog.module.css'
import { ChevronDown, CalendarDays, ChartNoAxesColumn, Download, FileDown, FileSpreadsheet, FileText, GraduationCap, StickyNote, Users, X } from 'lucide-react'
import { useTeacherReportSelection } from '../useTeacherReportSelection'
import { exportReport, type ExportSection } from '../services/reportService'
import s from './TeacherExportDialog.module.css'

const items = [
    ['grades', ChartNoAxesColumn, 'Điểm số', 'Kết quả bài kiểm tra, điểm trung bình'],
    ['attendance', Users, 'Điểm danh', 'Có mặt, vắng và đổi buổi'],
    ['notes', StickyNote, 'Ghi chú', 'Nhận xét, lưu ý theo buổi'],
    ['all', GraduationCap, 'Tất cả', 'Gồm điểm số, điểm danh và ghi chú'],
] as const
const all: ExportSection[] = ['grades', 'attendance', 'notes']
type Props = { classId: number; title: string; month: string; onClose: () => void }

export function TeacherExportDialog({ classId, title, month, onClose }: Props) {
    const dialog = useRef<HTMLDialogElement>(null)
    const picker = useRef<HTMLDetailsElement>(null)
    const [fileType, setFileType] = useState<'xlsx' | 'pdf'>('xlsx')
    const [error, setError] = useState('')
    const [busy, setBusy] = useState(false)
    const {
        bySession, setBySession, period, setPeriod, session, setSession, schedule, loadError,
        classes, selected, multiple, allSelected, caption, chooseClasses, classError, retrySelection,
        sections, setSections, valid, exportMonth, exportSession,
    } = useTeacherReportSelection(classId, title, month)

    useEffect(() => { dialog.current?.showModal() }, [])

    async function submit(event: FormEvent) {
        event.preventDefault()
        if (!valid || busy) return
        setBusy(true)
        setError('')
        try {
            await exportReport(exportMonth, selected, exportSession, sections, fileType)
            dialog.current?.close()
        } catch {
            setError('Chưa xuất được báo cáo. Kiểm tra lại lựa chọn và thử lại.')
            setBusy(false)
        }
    }

    return (
        <dialog ref={dialog} className={styles.dialog} aria-labelledby="export-heading"
            onClose={onClose} onPointerDown={event => {
                if (picker.current && !picker.current.contains(event.target as Node)) picker.current.open = false
            }} onCancel={event => {
                if (busy || picker.current?.open) event.preventDefault()
                if (picker.current?.open) picker.current.open = false
            }}>
            <header className={`${styles.dialogHead} ${s.head}`}>
                <span className={styles.dialogIcon}><FileDown size={26} aria-hidden="true" /></span>
                <div>
                    <h2 id="export-heading">Xuất báo cáo</h2>
                    <p>Chọn thời gian, nội dung và định dạng tệp cho lớp.</p>
                </div>
                <button type="button" className="dialog-close" aria-label="Đóng" disabled={busy}
                    onClick={() => dialog.current?.close()}><X size={20} /></button>
            </header>
            <form onSubmit={submit} onChange={() => setError('')}>
                <div className={`${styles.fields} ${s.body}`} inert={busy}>
                    <fieldset>
                        <legend>Thời gian và lớp học</legend>
                        <div className={`${styles.fieldGrid} ${s.filters}`}>
                            <label>Phạm vi
                                <select value={bySession ? 'session' : 'month'} onChange={e => setBySession(e.target.value === 'session')}>
                                    <option value="session">Theo buổi</option>
                                    <option value="month">Theo tháng</option>
                                </select>
                            </label>
                            {bySession ? <label>{multiple ? 'Tuần dạy' : 'Buổi học'}
                                <select value={session} aria-label={multiple ? 'Tuần dạy' : 'Buổi học'} onChange={e => setSession(Number(e.target.value))}>
                                    {!schedule?.length && <option value={0}>{loadError ? 'Không tải được lịch' : schedule ? 'Lớp chưa có buổi học' : 'Đang tải…'}</option>}
                                    {!!schedule?.length && !session && <option value={0} disabled>{multiple ? 'Chọn tuần dạy' : 'Chọn buổi học'}</option>}
                                    {schedule?.map(row => <option key={row.id} value={row.id}>{row.label}</option>)}
                                </select>
                            </label> : <label>Tháng
                                <span className={s.month}>
                                    <CalendarDays size={17} aria-hidden="true" />
                                    {period ? 'Tháng ' + period.split('-').reverse().join('/') : 'Chọn tháng'}
                                    <input type="month" aria-label="Tháng xuất báo cáo" min="2000-01" max="2099-12" value={period}
                                        onClick={e => e.currentTarget.showPicker?.()} onChange={e => setPeriod(e.target.value)} />
                                </span>
                            </label>}
                            <div className={s.classField}>
                                <span>Lớp</span>
                                <details ref={picker}>
                                    <summary aria-label={`Lớp: ${caption}`}><span>{caption}</span><ChevronDown size={16} /></summary>
                                    <div className={s.classList}>
                                        <label><input type="checkbox" checked={allSelected} disabled={classError}
                                            onChange={() => chooseClasses(allSelected ? [] : classes.map(row => row.id))} />
                                            Tất cả lớp học</label>
                                        {classes.map(row => <label key={row.id}>
                                            <input type="checkbox" checked={selected.includes(row.id)}
                                                onChange={e => chooseClasses(e.target.checked ? [...selected, row.id] : selected.filter(id => id !== row.id))} />
                                            {row.name}
                                        </label>)}
                                    </div>
                                </details>
                            </div>
                        </div>
                        {!selected.length && <p role="alert" className={styles.error}>Chọn ít nhất một lớp.</p>}
                        {multiple && <p className={styles.help}>Xuất chung một tệp, mỗi dòng có tên lớp.{bySession && ' Gồm mọi buổi có cùng số tuần dạy trong khoảng ngày hiển thị.'}</p>}
                        {bySession && sections.includes('grades') && <p className={styles.help}>Chỉ tính bài thi mở trong giờ của buổi đã chọn.</p>}
                        {(classError || (bySession && loadError)) && <p role="alert" className={styles.error}>Không tải được {classError ? 'danh sách lớp' : 'lịch học'}.{' '}
                            <button type="button" className="underline" onClick={retrySelection}>Thử lại</button>
                        </p>}
                    </fieldset>
                    <fieldset>
                        <legend>Nội dung báo cáo</legend>
                        <div className={`${styles.fieldGrid} ${s.choices}`}>
                            {items.map(([key, Icon, name, info]) => <label key={key}>
                                <Icon size={20} aria-hidden="true" />
                                <span>{name}<small>{info}</small></span>
                                <input type="checkbox" aria-label={name} checked={key === 'all' ? sections.length === all.length : sections.includes(key)}
                                    onChange={e => setSections(key === 'all' ? (e.target.checked ? all : []) :
                                        e.target.checked ? [...sections, key] : sections.filter(item => item !== key))} />
                            </label>)}
                        </div>
                        {!sections.length && <p className={styles.error} role="alert">Chọn ít nhất một nội dung.</p>}
                    </fieldset>
                    <fieldset>
                        <legend>Định dạng tệp</legend>
                        <div className={`${styles.fieldGrid} ${s.choices}`}>
                            <label><FileSpreadsheet size={20} aria-hidden="true" />Excel (.xlsx)
                                <input type="radio" name="format" checked={fileType === 'xlsx'} onChange={() => setFileType('xlsx')} />
                            </label>
                            <label><FileText size={20} aria-hidden="true" />PDF (.pdf)
                                <input type="radio" name="format" checked={fileType === 'pdf'} onChange={() => setFileType('pdf')} />
                            </label>
                        </div>
                    </fieldset>
                    {error && <p className={styles.error} role="alert">{error}</p>}
                </div>
                <footer className={`${styles.dialogFooter} ${s.actions}`}>
                    <button type="button" className={buttons.button} disabled={busy} onClick={() => dialog.current?.close()}>Hủy</button>
                    <button type="submit" className={`${buttons.button} ${buttons.primary}`} disabled={busy || !valid}>
                        <Download size={16} />{busy ? 'Đang tạo tệp…' : 'Xuất báo cáo'}
                    </button>
                </footer>
            </form>
        </dialog>
    )
}
