import { useEffect, useRef, useState } from 'react'
import { isAxiosError } from 'axios'
import { CheckCircle2, Download, FileSpreadsheet, UploadCloud, X } from 'lucide-react'
import { downloadAccounts, downloadTemplate, uploadStudents, type ImportResult } from '../services/studentImportService'
import s from './TeacherImportDialog.module.css'

export function TeacherImportDialog({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
    const dialog = useRef<HTMLDialogElement>(null)
    const input = useRef<HTMLInputElement>(null)
    const [file, setFile] = useState<File>()
    const [result, setResult] = useState<ImportResult>()
    const [error, setError] = useState('')
    const [busy, setBusy] = useState('')
    const [downloaded, setDownloaded] = useState(false)
    const done = Boolean(result?.passwords)
    const invalid = result?.rows.filter(r => r.errors.length) ?? []
    const preview = result?.rows ?? []
    const unassigned = preview.filter(r => !r.classroom).length
    useEffect(() => { dialog.current?.showModal() }, [])

    function close() {
        if (busy) return
        if (done && !downloaded && !window.confirm('Bạn chưa tải mật khẩu tạm. Đóng cửa sổ sẽ mất danh sách mật khẩu. Vẫn đóng?')) return
        onClose()
    }

    async function run(label: string, task: () => Promise<void>) {
        if (busy) return
        setBusy(label)
        setError('')
        try {
            await task()
        } catch (e) {
            const detail = isAxiosError(e) && e.response?.data?.detail
            setError(typeof detail === 'string' ? detail : 'Không nhận được kết quả. Kiểm tra kết nối và danh sách học sinh trước khi thử lại.')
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
        void run('Đang kiểm tra file…', async () => setResult(await uploadStudents(next)))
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
        <header>
            <span className={s.icon}>{done ? <CheckCircle2 /> : <FileSpreadsheet />}</span>
            <h2 id="import-title">{done ? 'Đã tạo ' + preview.length + ' tài khoản' : 'Nhập danh sách học sinh'}</h2>
            <button disabled={!!busy} onClick={close} aria-label="Đóng"><X /></button>
        </header>
        <section>
            {!done && <>
                <div className={s.template}>
                    <div><strong>1. Điền biểu mẫu Excel</strong>
                        <p>Chọn khối trước khi chọn lớp. Có thể để trống lớp và SĐT phụ huynh.</p></div>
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
                {done ? <p>Tải danh sách mật khẩu tạm trước khi đóng. Chỉ gửi riêng cho từng em. Học sinh cần đổi mật khẩu khi đăng nhập lần đầu.</p> :
                    <p>{invalid.length ? 'Sửa các dòng dưới đây rồi tải lại file. Chưa tạo tài khoản nào.' : 'Kiểm tra thông tin trước khi tạo tài khoản thật.'}</p>}
                <div className={s.scroll}><table>
                    <thead><tr><th>Dòng</th><th>Học sinh</th><th>Trường</th><th>Khối</th><th>Lớp</th>{!!invalid.length && <th>Cần sửa</th>}</tr></thead>
                    <tbody>{(invalid.length ? invalid : preview).map(r => <tr key={r.line}>
                        <td>{r.line}</td><td>{r.name}<small>{r.phone}</small>{r.parent && <small>PH · {r.parent}</small>}</td>
                        <td>{r.school}</td><td>{r.grade}</td><td>{r.classroom || 'Chưa xếp lớp'}</td>
                        {!!invalid.length && <td className={s.error}>{r.errors.join(' · ')}</td>}
                    </tr>)}</tbody>
                </table></div>
            </div>}
            {error && <p className={s.error} role="alert">{error}</p>}
            {busy && <p role="status">{busy}</p>}
        </section>
        <footer>
            <button onClick={close} disabled={!!busy}>{done ? 'Đóng' : 'Hủy'}</button>
            {done && result ? <button className={s.primary} disabled={!!busy}
                onClick={() => run('Đang tải…', async () => { await downloadAccounts(result); setDownloaded(true) })}>
                <Download />Tải tài khoản</button> :
                <button className={s.primary} disabled={!result || !!busy || !!invalid.length} onClick={submit}>
                    {result && !invalid.length ? 'Tạo ' + preview.length + ' tài khoản' : 'Xác nhận tạo học sinh'}</button>}
        </footer>
    </dialog>
}
