import { useState } from 'react'
import { useTeacherScheduleData } from '../services/useTeacherScheduleData'
import { assign, loadAssignment } from './shiftService'

export function TeacherAssistantAssignment({ classId }: { classId?: number }) {
    const { data, failed, retry } = useTeacherScheduleData(false, String(classId || 0), loadAssignment)
    const [busy, setBusy] = useState(false)
    const [message, setMessage] = useState('')
    if (failed || !data) return <div className="p-2 text-sm">
        {failed ? <button type="button" onClick={retry}>Chưa tải được trợ giảng · Thử lại</button> : 'Đang tải trợ giảng…'}
        {!classId && <select required name="assistant" aria-label="Trợ giảng" className="sr-only"><option value="" /></select>}
    </div>
    const entries = Object.entries(data.staff)
    async function save(form: FormData) {
        if (!classId || !data || busy) return
        setBusy(true)
        setMessage('')
        try {
            await assign(classId, Number(form.get('assistant')), data.current)
            setMessage('Đã lưu phân công.')
        } catch {
            setMessage('Không lưu được. Kiểm tra lại phân công hiện tại.')
        } finally {
            setBusy(false)
            retry()
        }
    }
    const field = <label className="flex flex-wrap items-center gap-2 text-sm font-semibold">Trợ giảng phụ trách
        <select key={data.current} name="assistant" required defaultValue={data.current ?? ''}
            className="max-w-full rounded-xl border border-blue-200 bg-white px-3 py-2">
            <option value="" disabled>{entries.length ? 'Chọn trợ giảng' : 'Chưa có tài khoản trợ giảng'}</option>
            {entries.map(([id, name]) => <option key={id} value={id}>{name} · #{id}</option>)}
        </select>
    </label>
    return classId ? <form noValidate action={save} className="flex flex-wrap items-center gap-3 rounded-2xl bg-blue-50 p-3">
        {field}
        <button disabled={busy || !entries.length} className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
            {busy ? 'Đang lưu…' : 'Lưu phân công'}
        </button>
        <span role="status" className="text-sm">{message}</span>
    </form> : field
}
