import { Download } from 'lucide-react'
import { useState } from 'react'
import { formatCenterDate } from '../../../../../lib/date'
import { downloadClassAttendanceMonth } from '../services/teacherAttendanceService'

/** Chọn tháng rồi tải bảng điểm danh Excel: mỗi hàng một học sinh, mỗi cột một buổi trong tháng. */
export function TeacherAttendanceExport({ classId, className }: { classId: number; className: string }) {
    const [month, setMonth] = useState(() => formatCenterDate(new Date()).slice(0, 7))
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')

    async function download() {
        if (busy || !month) return
        if (month < '2000-01' || month > '2099-12') {
            setError('Chọn tháng từ 01/2000 đến 12/2099.')
            return
        }
        setBusy(true)
        setError('')
        try {
            await downloadClassAttendanceMonth(classId, className, month)
        } catch {
            setError('Chưa tải được bảng điểm danh. Vui lòng thử lại.')
        } finally {
            setBusy(false)
        }
    }

    return (
        <div className="attendance-export">
            <label>Xuất điểm danh tháng
                <input type="month" disabled={busy} value={month} min="2000-01" max="2099-12" required onChange={event => { setError(''); setMonth(event.target.value) }} />
            </label>
            <button type="button" className="class-button class-primary" disabled={busy || !month} onClick={download}>
                <Download size={16} aria-hidden="true" />{busy ? 'Đang tạo tệp…' : 'Tải Excel'}
            </button>
            {error && <p role="alert" className="attendance-export-error">{error}</p>}
        </div>
    )
}
