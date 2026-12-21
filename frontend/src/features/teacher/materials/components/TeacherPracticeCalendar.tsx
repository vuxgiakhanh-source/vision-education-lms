import { CalendarDays } from 'lucide-react'
import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { isAxiosError } from 'axios'
import { authenticatedApi } from '../../../auth/session/authenticatedApi'

const path = '/teacher/practice/calendar'
type Calendar = { version: number; boundaries: string[] }

export function TeacherPracticeCalendar() {
    const modal = useRef<HTMLDialogElement>(null)
    const [calendar, setCalendar] = useState<Calendar>()
    const [error, setError] = useState('')
    const [saving, setSaving] = useState(false)
    const [open, setOpen] = useState(false)
    const request = useRef<AbortController | null>(null)

    async function show() {
        setCalendar(undefined)
        setError('')
        setOpen(true)
        const controller = new AbortController()
        request.current = controller
        try {
            const { data } = await authenticatedApi.get<Calendar>(path, { signal: controller.signal })
            if (!controller.signal.aborted) setCalendar(data)
        } catch {
            if (!controller.signal.aborted) setError('Chưa tải được lịch. Đóng và mở lại để thử lại.')
        }
    }

    async function save() {
        if (saving || !calendar) return
        setSaving(true)
        setError('')
        try {
            await authenticatedApi.put(path, calendar)
            modal.current?.close()
        } catch (reason) {
            const status = isAxiosError(reason) && reason.response?.status
            setError(status === 409 ? 'Lịch đã thay đổi. Đóng và mở lại trước khi sửa.'
                : status === 422 ? 'Kiểm tra lại ngày và thứ tự hai học kỳ. Không dùng ngày 29/02.'
                : 'Chưa lưu được lịch. Vui lòng thử lại.')
        } finally { setSaving(false) }
    }

    return <>
        <button type="button" className="mr-2 inline-flex items-center gap-2 rounded-xl font-semibold"
            title="Lịch học kỳ tự luyện" aria-label="Lịch học kỳ tự luyện" onClick={show}>
            <CalendarDays size={18} /><span className="hidden md:inline">Lịch học kỳ</span>
        </button>
        {open && createPortal(<dialog ref={node => {
            modal.current = node
            if (node && !node.open) node.showModal()
        }} aria-label="Lịch học kỳ tự luyện" onClose={() => { request.current?.abort(); setOpen(false) }}
            onCancel={event => { if (saving) event.preventDefault() }}
            className="m-auto w-[min(94vw,30rem)] rounded-2xl bg-white p-5 text-slate-900 shadow-xl backdrop:bg-slate-950/40">
            <h2 className="text-xl font-bold">Lịch học kỳ tự luyện</h2>
            <p className="mt-2 text-sm text-slate-600">Áp dụng hằng năm cho thống kê của mọi khối. Tính cả ngày kết thúc. Nhập ngày/tháng, ví dụ 05/09.</p>
            {!calendar && !error && <p role="status">Đang tải lịch…</p>}
            <form onSubmit={event => { event.preventDefault(); void save() }}>
                {calendar && [0, 2].map(i => <fieldset key={i} className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-blue-50 p-3">
                    <legend className="font-semibold text-blue-900">Học kỳ {i ? 'II' : 'I'}</legend>
                    {['Bắt đầu', 'Kết thúc'].map((title, j) => <label key={title} className="min-w-0 text-sm">{title}
                        <input className="mt-1 block w-full rounded-lg border border-blue-200 bg-white p-2" required
                            pattern="[0-9]{2}/[0-9]{2}" placeholder="dd/mm" maxLength={5} disabled={saving}
                            defaultValue={calendar.boundaries[i+j].split('-').reverse().join('/')}
                            onChange={event => {
                                const boundaries = [...calendar.boundaries]
                                boundaries[i+j] = event.target.value.split('/').reverse().join('-')
                                setCalendar({ ...calendar, boundaries })
                            }} />
                    </label>)}
                </fieldset>)}
                {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
                <div className="mt-5 flex justify-end gap-3">
                    <button type="button" disabled={saving} onClick={() => modal.current?.close()} className="rounded-xl border px-4 py-2">Hủy</button>
                    <button disabled={saving || !calendar} className="rounded-xl bg-blue-700 px-4 py-2 font-semibold text-white disabled:opacity-50">{saving ? 'Đang lưu…' : 'Lưu lịch'}</button>
                </div>
            </form>
        </dialog>, document.body)}
    </>
}
