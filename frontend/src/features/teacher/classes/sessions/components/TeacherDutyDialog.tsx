import { primaryButton, secondaryButton } from '../../../../../components/buttonClasses'
import { DialogHead } from '../../../../../components/DialogHead'
import { TeacherAssistantSelect } from '../../../schedule/shift_transfers/components/TeacherAssistantSelect'
import { useEffect, useRef, useState } from 'react'
import { isAxiosError } from 'axios'
import { UserCheck } from 'lucide-react'
import { changeDuty, type ClassDuties, type ClassDuty } from '../../../schedule/shift_transfers/services/shiftService'
import type { TeacherSessionRecord } from '../../../sessions/types/teacherSessionTypes'
import styles from './teacherClassSessionsClasses'

export type DutySelection = {
    session: TeacherSessionRecord & { week: string }
    duty: ClassDuty
    staff: ClassDuties['staff']
}

export function dutyName(duty: ClassDuty, staff: ClassDuties['staff']) {
    if (duty.kind === 'excluded') return 'Không tính công'
    const uid = duty.actual ?? duty.owner
    return uid ? staff[uid]?.name ?? 'Chưa xác định' : 'Chưa phân công'
}

export function TeacherDutyDialog({ session, duty, staff, close }: DutySelection & { close: (saved: boolean) => void }) {
    const ref = useRef<HTMLDialogElement>(null)
    const [choice, setChoice] = useState(duty.actual ? String(duty.actual) : '')
    const [reason, setReason] = useState('')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    useEffect(() => { ref.current?.showModal() }, [])
    const ended = duty.ended
    const old = dutyName(duty, staff)
    const options = Object.entries(staff).filter(([, person]) => ended || person.active)
    const selected = staff[Number(choice)]
    const skip = ended && choice === 'skip'
    const disabled = busy || (!skip && !selected) || (ended ? !reason.trim() : Number(choice) === duty.owner || !selected?.active)
    return <dialog ref={ref} className={styles.dutyDialog} aria-labelledby="duty-heading"
        onCancel={e => { e.preventDefault(); if (!busy) close(false) }}>
        <form onSubmit={async e => {
            e.preventDefault()
            if (disabled) return
            setBusy(true)
            try {
                await changeDuty(session.id, duty, skip ? null : Number(choice), reason.trim())
                close(true)
            } catch (err) {
                const detail = isAxiosError(err) && err.response?.data?.detail
                setError(typeof detail === 'string' ? detail : 'Chưa lưu được. Hãy kiểm tra lại phân công.')
                setBusy(false)
            }
        }}>
            <DialogHead icon={UserCheck} title={ended ? 'Xác nhận người thực dạy' : 'Đổi trợ giảng cho buổi này'} id="duty-heading" flush busy={busy} onClose={() => close(false)} />
            <div><b>{session.className} · {session.week}</b><br />{session.date.split('-').reverse().join('/')} · {session.timeRange}</div>
            <label>{ended ? 'Người thực dạy' : 'Trợ giảng'}
                <TeacherAssistantSelect value={choice} disabled={busy} required onChange={e => setChoice(e.target.value)}
                    placeholder="Chọn trợ giảng" skip={ended}
                    staff={options.map(([id, person]) => [id, person.name + (person.active ? '' : ' (đã khóa)')])} />
            </label>
            {ended && <label>Lý do điều chỉnh
                <textarea value={reason} maxLength={250} required disabled={busy} onChange={e => setReason(e.target.value)} />
            </label>}
            <p>{ended ? <>
                {skip ? 'Buổi này sẽ không tính công.' : selected ? 'Tính 1 công cho ' + selected.name + '.' : 'Chọn người thực dạy hoặc không tính công.'}
                {' '}Bảng lương tháng {session.date.slice(5, 7)}/{session.date.slice(0, 4)} sẽ được tính lại.
            </> : <>
                {selected && duty.owner !== Number(choice) ? selected.name + (duty.owner ? ' sẽ thay ' + old : ' sẽ phụ trách') + ' trong buổi này.' : 'Hiện tại · ' + old}
                {' '}Các buổi khác giữ nguyên.
            </>}</p>
            {error && <span role="alert">{error}</span>}
            <footer><button className={secondaryButton} type="button" disabled={busy} onClick={() => close(false)}>Hủy</button>
                <button className={primaryButton} disabled={disabled}>{busy ? 'Đang lưu…' : ended ? 'Xác nhận công' : 'Lưu phân công'}</button></footer>
        </form>
    </dialog>
}
