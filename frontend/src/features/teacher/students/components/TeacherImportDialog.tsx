import { primaryButton, secondaryButton } from '../../../../components/buttonClasses'
import { DialogHead } from '../../../../components/DialogHead'
import { useEffect, useRef, useState } from 'react'
import { isAxiosError } from 'axios'
import { CheckCircle2, Download, FileSpreadsheet, UploadCloud } from 'lucide-react'
import { formatDayMonthYear } from '../../../../lib/date'
import { useLiveRevision } from '../../../../lib/useLiveRevision'
import { useAuthProfile } from '../../../auth/guards/AuthGuard'
import { getStudentCreateOptions } from '../services/studentCreateService'
import { downloadAccounts, downloadTemplate, uploadStudents, type ImportResult } from '../services/studentImportService'
import s from './teacherImportDialogClasses'

export function TeacherImportDialog({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
    const dialog = useRef<HTMLDialogElement>(null)
    const input = useRef<HTMLInputElement>(null)
    const [file, setFile] = useState<File>()
    const [result, setResult] = useState<ImportResult>()
    const [error, setError] = useState('')
    const [busy, setBusy] = useState('')
    const assistant = useAuthProfile()?.role === 'teaching_assistant'
    const live = useLiveRevision(assistant, 'classes')
    const done = Boolean(result?.passwords)
    const invalid = result?.rows.filter(r => r.errors.length) ?? []
    const preview = result?.rows ?? []
    const unassigned = preview.filter(r => !r.classroom).length
    useEffect(() => { dialog.current?.showModal() }, [])

    useEffect(() => {
        if (!assistant || !result || invalid.length || busy) return
        const controller = new AbortController()
        getStudentCreateOptions(controller.signal).then(options => {
            const ids = new Set(options.classes.map(c => c.id))
            if (!controller.signal.aborted && result.rows.some(row => !row.class_id || !ids.has(row.class_id))) {
                setResult(undefined)
                setError('Phân công lớp đã thay đổi. Hãy kiểm tra lại danh sách.')
            }
        }).catch(() => {
            if (!controller.signal.aborted) {
                setResult(undefined)
                setError('Không kiểm tra được quyền phụ trách. Hãy tải lại file.')
            }
        })
        return () => controller.abort()
    }, [assistant, result, invalid.length, live, busy])

    function close() {
        if (busy) return
        onClose()
    }

    async function run(label: string, task: () => Promise<void>) {
        if (busy) return
        setBusy(label)
        setError('')
        try {
            await task()
        } catch (e) {
            if (isAxiosError(e) && [403, 404, 409].includes(e.response?.status ?? 0)) setResult(undefined)
            const detail = isAxiosError(e) && e.response?.data?.detail
            setError(typeof detail === 'string' ? detail : 'Không nhận được kết quả. Kiểm tra kết nối rồi thử lại.')
        } finally {
            setBusy('')
        }
    }

    function inspect(next?: File) {
        if (!next || busy) return
        setResult(undefined)
        setFile(next)
        if (!/\.xlsx$/i.test(next.name) || next.size > 2000000) {
            setError('Chọn file .xlsx tối đa 2 MB.')
            return
        }
        void run('Đang kiểm tra file…', async () => {
            const checked = await uploadStudents(next)
            setResult(checked)
            if (checked.passwords) onCreated()
        })
    }

    function submit() {
        if (!file || !result || invalid.length || done) return
        void run('Đang tạo tài khoản, vui lòng giữ trang này mở…', async () => {
            const saved = await uploadStudents(file, result.fingerprint)
            setResult(saved)
            onCreated()
        })
    }

    return <dialog className={s.dialog} ref={dialog} aria-labelledby="import-title"
        onCancel={event => { event.preventDefault(); close() }}>
        <DialogHead icon={done ? CheckCircle2 : FileSpreadsheet} title={done ? 'Đã tạo ' + preview.length + ' tài khoản' : 'Nhập danh sách học sinh'} id="import-title" busy={!!busy} onClose={close} />
        <section>
            {!done && <>
                <div className={s.template}>
                    <div><strong>1. Điền biểu mẫu Excel</strong>
                        <p>{assistant ? 'Mỗi dòng cần chọn một lớp bạn phụ trách. Có thể để trống SĐT phụ huynh.'
                            : 'Chọn khối trước khi chọn lớp. Có thể để trống lớp và SĐT phụ huynh.'}</p>
                        <p>Ngày sinh không bắt buộc. Nhập ngày/tháng/năm (ví dụ 4/3/2010) hoặc dùng ô ngày Excel. Mẫu cũ 6 cột vẫn dùng được.</p></div>
                    <button disabled={!!busy} onClick={() => run('Đang tải mẫu…', downloadTemplate)}><Download />Tải biểu mẫu</button>
                </div>
                <strong>2. Tải danh sách lên</strong>
                <input hidden ref={input} type="file" accept=".xlsx" onChange={e => {
                    inspect(e.target.files?.[0])
                    e.target.value = ''
                }} />
                <button className={s.drop} disabled={!!busy} onClick={() => input.current?.click()}
                    onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); inspect(e.dataTransfer.files[0]) }}>
                    <UploadCloud />
                    <span>{file ? file.name + ' · Chọn lại' : 'Chọn file Excel hoặc kéo thả vào đây'}</span>
                    <small>.xlsx · Tối đa 2 MB · 500 học sinh</small>
                </button>
            </>}
            {result && <div aria-live="polite">
                <strong>{done ? preview.length - unassigned + ' đã xếp lớp' : preview.length - invalid.length + '/' + preview.length + ' hợp lệ'}
                    {invalid.length ? ' · ' + invalid.length + ' dòng cần sửa' : ' · ' + unassigned + ' chưa xếp lớp'}</strong>
                {done ? <p>Mật khẩu ban đầu là <strong>{result.passwords?.[0]}</strong>. Học sinh cần đổi mật khẩu khi đăng nhập lần đầu.</p> :
                    <p>{invalid.length ? 'Sửa các dòng dưới đây rồi tải lại file. Chưa tạo tài khoản nào.' : 'Kiểm tra thông tin trước khi tạo tài khoản thật.'}</p>}
                <div className={s.scroll}><table>
                    <thead><tr><th>Dòng</th><th>Học sinh</th><th>Ngày sinh</th><th>Trường</th><th>Khối</th><th>Lớp</th>{!!invalid.length && <th>Cần sửa</th>}</tr></thead>
                    <tbody>{(invalid.length ? invalid : preview).map(r => <tr key={r.line}>
                        <td>{r.line}</td><td>{r.name}<small>{r.phone}</small>{r.parent && <small>PH · {r.parent}</small>}</td>
                        <td>{r.date_of_birth ? formatDayMonthYear(r.date_of_birth) : '—'}</td>
                        <td>{r.school}</td><td>{r.grade}</td><td>{r.classroom || 'Chưa xếp lớp'}</td>
                        {!!invalid.length && <td className={s.error}>{r.errors.join(' · ')}</td>}
                    </tr>)}</tbody>
                </table></div>
            </div>}
            {error && <p className={s.error} role="alert">{error}</p>}
            {busy && <p role="status">{busy}</p>}
        </section>
        <footer>
            <button className={secondaryButton} onClick={close} disabled={!!busy}>{done ? 'Đóng' : 'Hủy'}</button>
            {done && result ? <button className={primaryButton} disabled={!!busy}
                onClick={() => run('Đang tải…', async () => {
                    // A fresh preview only reads the receipt, never creates accounts.
                    const checked = assistant && file ? await uploadStudents(file) : result
                    if (!checked.passwords) {
                        setResult(undefined)
                        setError('Không còn kết quả nhập. Hãy kiểm tra lại danh sách.')
                        return
                    }
                    await downloadAccounts(checked)
                })}>
                <Download />Tải tài khoản</button> :
                <button className={primaryButton} disabled={!result || !!busy || !!invalid.length} onClick={submit}>
                    {result && !invalid.length ? 'Tạo ' + preview.length + ' tài khoản' : 'Xác nhận tạo học sinh'}</button>}
        </footer>
    </dialog>
}
