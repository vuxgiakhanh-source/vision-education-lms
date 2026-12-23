import { X } from 'lucide-react'
import { ScheduleTransferButton } from '../../../../components/ScheduleTransferButton'
import { useRef, useState } from 'react'
import { isAxiosError } from 'axios'
import { useTeacherScheduleData } from '../services/useTeacherScheduleData'
import { decide, loadBoard, offer, shiftLabel } from './shiftService'

const control = 'w-full rounded-xl border border-blue-200 bg-white p-2 text-sm'
const primary = 'rounded-xl bg-blue-600 px-4 py-2 font-semibold text-white disabled:opacity-50'
const secondary = 'rounded-xl border border-blue-200 bg-white px-3 py-2 font-semibold text-blue-700'

export function AssistantShiftDialog() {
    const dialog = useRef<HTMLDialogElement>(null)
    const { data, failed, retry } = useTeacherScheduleData(false, 'requests', loadBoard)
    const [swap, setSwap] = useState(false)
    const [recipient, setRecipient] = useState(0)
    // Ô chọn do React giữ: gửi xong ca đó rời danh sách, ô không được tự nhảy sang ca kế tiếp.
    const [source, setSource] = useState(0)
    const [target, setTarget] = useState(0)
    const [busy, setBusy] = useState(false)
    const [message, setMessage] = useState('')
    const requests = data?.requests ?? []
    const incoming = requests.filter(r => r.sender !== data?.me).length
    const available = data?.shifts.filter(s => s.owner === data.me && !requests.some(r => r.source.id === s.id)) ?? []
    const targets = data?.shifts.filter(s => s.owner === recipient) ?? []
    // Lịch tải lại có thể làm ca đang chọn biến mất; khi đó coi như chưa chọn để không gửi nhầm ca khác.
    const chosenSource = available.some(s => s.id === source) ? source : 0
    const chosenTarget = targets.some(s => s.id === target) ? target : 0
    async function run(operation: () => Promise<unknown>, success: string, done?: () => void) {
        if (busy) return
        setBusy(true)
        setMessage('')
        try {
            await operation()
            done?.()
            setMessage(success)
        } catch (error) {
            const detail = isAxiosError(error) && error.response?.data?.detail
            setMessage(typeof detail === 'string' ? detail : 'Chưa xử lý được, vui lòng kiểm tra lại lịch.')
        } finally {
            retry()
            setBusy(false)
        }
    }
    return <>
        <ScheduleTransferButton label={incoming > 0 ? 'Đổi ca (' + incoming + ')' : 'Đổi ca'}
            onClick={event => {
                event.currentTarget.focus()
                retry()
                setMessage('')
                dialog.current?.showModal()
            }} />
        <dialog ref={dialog} aria-labelledby="shift-title" className="m-auto max-h-[88dvh] w-[min(94vw,34rem)] overflow-auto rounded-3xl bg-white p-5 text-sm text-slate-900 shadow-xl backdrop:bg-slate-950/40">
            <header className="mb-4 flex items-center justify-between">
                <h2 id="shift-title" className="text-xl font-bold">Đổi ca và làm thay</h2>
                <button aria-label="Đóng" className={secondary} onClick={() => dialog.current?.close()}><X size={18} /></button>
            </header>
            {failed ? <button onClick={retry} className={secondary}>Chưa tải được lịch · Thử lại</button> :
                !data ? <p>Đang tải lịch…</p> : <>
                    <form noValidate className="space-y-3" onSubmit={event => {
                        event.preventDefault()
                        if (!chosenSource || (swap && !chosenTarget)) return setMessage('Chọn đủ ca cần đổi.')
                        void run(() => offer(chosenSource, recipient, swap ? chosenTarget : 0), 'Đã gửi. Lịch giữ nguyên đến khi có người nhận.',
                            () => { setSource(0); setTarget(0) })
                    }}>
                        <div className="flex flex-wrap gap-2">
                            {[false, true].map(value => <button key={String(value)} type="button" aria-pressed={swap === value}
                                className={swap === value ? primary : secondary} onClick={() => { setSwap(value); setRecipient(0); setTarget(0); setMessage('') }}>
                                {value ? 'Đổi ca với đồng nghiệp' : 'Nhờ làm thay'}
                            </button>)}
                        </div>
                        {available.length ? <>
                            <label className="block">Ca của bạn trong 90 ngày tới
                                <select name="source" className={control} value={chosenSource} onChange={e => setSource(Number(e.target.value))}>
                                    <option value={0} disabled>Chọn ca</option>
                                    {available.map(s => <option key={s.id} value={s.id}>{shiftLabel(s)}</option>)}
                                </select>
                            </label>
                            <label className="block">Người nhận
                                <select className={control} value={recipient} onChange={e => { setRecipient(Number(e.target.value)); setTarget(0) }}>
                                    <option value={0}>{swap ? 'Chọn trợ giảng' : 'Tất cả trợ giảng khác'}</option>
                                    {Object.entries(data.staff).filter(([id]) => Number(id) !== data.me).map(([id, name]) =>
                                        <option key={id} value={id}>{name} · #{id}</option>)}
                                </select>
                            </label>
                            {swap && <label className="block">Ca bạn nhận lại
                                <select name="target" className={control} value={chosenTarget} onChange={e => setTarget(Number(e.target.value))}>
                                    <option value={0} disabled>{recipient && !targets.length ? 'Không có ca phù hợp' : 'Chọn ca đổi'}</option>
                                    {targets.map(s => <option key={s.id} value={s.id}>{shiftLabel(s)}</option>)}
                                </select>
                            </label>}
                            <button disabled={busy || swap && !targets.length} className={primary}>Gửi yêu cầu</button>
                        </> : <p>Không có ca để gửi yêu cầu trong 90 ngày tới.</p>}
                    </form>
                    <p role="status" className="my-3 font-semibold text-blue-800">{message}</p>
                    <h3 className="border-t border-blue-100 pt-3 font-bold">Đang chờ ({requests.length})</h3>
                    {requests.map(r => <article key={r.id} className="mt-2 space-y-2 rounded-xl bg-blue-50 p-3">
                        <strong>{data.staff[r.sender]} → {r.recipient ? data.staff[r.recipient] : 'Mọi trợ giảng'}</strong>
                        <p>{shiftLabel(r.source)}</p>
                        {r.exchange && <p>Đổi với {shiftLabel(r.exchange)}</p>}
                        <div className="flex gap-2">
                            {r.sender === data.me ?
                                <button disabled={busy} className={secondary} onClick={() => run(() => decide(r.id, 'cancel'), 'Đã hủy yêu cầu.')}>Hủy yêu cầu</button>
                                : <>
                                    <button disabled={busy} className={primary} onClick={() => run(() => decide(r.id, 'accept'), 'Đã nhận ca và cập nhật lịch.')}>Nhận ca</button>
                                    {r.recipient && <button disabled={busy} className={secondary} onClick={() => run(() => decide(r.id, 'reject'), 'Đã từ chối.')}>Từ chối</button>}
                                </>}
                        </div>
                    </article>)}
                </>}
        </dialog>
    </>
}
