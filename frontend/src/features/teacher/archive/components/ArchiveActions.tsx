import { primaryButton, secondaryButton } from '../../../../components/buttonClasses'
import { UserRound } from 'lucide-react'
import { DialogHead } from '../../../../components/DialogHead'
import { useEffect, useRef, useState } from 'react'
import { isAxiosError } from 'axios'
import { masked, placement, statuses, updateStudent, type Former } from '../services/archiveService'

const dialogClass = `m-auto w-[min(440px,92vw)] rounded-[18px] border-0 bg-white p-[24px] text-inherit backdrop:bg-[#0c234266]
    [&_h2]:text-[1.3rem] [&_h2]:font-[750] [&_p]:mt-[10px] [&_p]:[overflow-wrap:anywhere] [&_[role=alert]]:text-[#a82032]
    [&_code]:bg-[#eef4fd] [&_code]:p-[4px] [&_code]:select-all
    [&>div]:mt-[22px] [&>div]:flex [&>div]:flex-wrap [&>div]:justify-end [&>div]:gap-[10px]
    [&_button]:rounded-[9px] [&_button]:border [&_button]:border-[#ccdef8] [&_button]:bg-[#edf5ff] [&_button]:px-[13px] [&_button]:py-[8px]
    [&_button]:text-[.88rem] [&_button]:font-bold [&_button]:text-(--blue)
    [&_button:last-child]:bg-(--blue) [&_button:last-child]:text-white
    [&_select]:mt-[18px] [&_select]:w-full [&_select]:rounded-[9px] [&_select]:border [&_select]:border-(--line) [&_select]:p-[10px]`

type Props = {
    student: Former
    admin: boolean
    close: () => void
    refresh: () => void
}
const labels = { unlock: 'Mở khóa', resume: 'Cho học lại', assign: 'Xếp lớp', promote: 'Chuyển thành trợ giảng' }
type Action = keyof typeof labels

export function ArchiveActions({ student, admin, close, refresh }: Props) {
    const dialog = useRef<HTMLDialogElement>(null)
    const [person, setPerson] = useState(student)
    const [action, setAction] = useState<Action>()
    const [options, setOptions] = useState<Awaited<ReturnType<typeof placement>>>()
    const [target, setTarget] = useState(0)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const [message, setMessage] = useState('')
    const [password, setPassword] = useState('')
    const [done, setDone] = useState(false)
    const restricted = person.locked && !person.can_unlock
    const next = person.locked ? 'unlock' : person.withdrawn ? 'resume' : 'assign'
    useEffect(() => {
        const element = dialog.current!
        element.showModal()
        return () => element.close()
    }, [])
    useEffect(() => {
        if (action !== 'assign') return
        let active = true
        placement(person.id).then(data => {
            if (!active) return
            if (!data.actions.includes('assign') || data.version !== person.enrollment_version) {
                setError('Hồ sơ đã thay đổi. Đóng và mở lại để kiểm tra.')
                refresh()
            } else setOptions(data)
        }).catch(() => { if (active) setError('Không tải được danh sách lớp.') })
        return () => { active = false }
    }, [action, person.id, person.enrollment_version, refresh])

    async function confirm() {
        if (!action || busy) return
        setBusy(true)
        setMessage('')
        setError('')
        try {
            const secret = await updateStudent(person, action, action === 'assign' ? target : undefined)
            if (secret) setPassword(secret)
            if (action === 'unlock') {
                setPerson({ ...person, locked: false, version: person.version + 1 })
                setMessage('Đã mở khóa tài khoản.' + (person.current ? ' Học sinh vẫn thuộc lớp ' + person.current + '.' : ''))
                if (person.current) setDone(true)
            } else if (action === 'resume') {
                setPerson({ ...person, withdrawn: false, enrollment_version: person.enrollment_version + 1 })
                setMessage('Đã cho học lại. Có thể xếp lớp ngay hoặc để sau.')
            } else {
                setDone(true)
                setMessage(action === 'assign' ? 'Đã xếp lớp thành công.' : 'Đã chuyển thành trợ giảng. Hãy lưu mật khẩu tạm trước khi đóng.')
            }
            setAction(undefined)
            refresh()
        } catch (e) {
            const detail = isAxiosError(e) && e.response?.data?.detail
            setError(typeof detail === 'string' ? detail : 'Không xác nhận được kết quả. Đóng và kiểm tra lại hồ sơ.')
            refresh()
        } finally { setBusy(false) }
    }

    return <dialog ref={dialog} className={dialogClass} aria-labelledby="archive-person"
        onCancel={e => { e.preventDefault(); if (!busy && !password) close() }}>
        <DialogHead icon={UserRound} title={person.name} id="archive-person" note={`HS${person.id} · ${masked(person.phone)} · Khối ${person.grade}`} flush busy={busy || !!password} onClose={close} />
        {!done && <p>{statuses(person) || 'Chưa xếp lớp'}</p>}
        {message && <p role="status">{message}</p>}
        {password && <p>Mật khẩu tạm <code>{password}</code></p>}
        {restricted && <p>Vui lòng liên hệ admin để mở khóa tài khoản.</p>}
        {error && <p role="alert">{error}</p>}
        {action === 'assign' && !error && (!options ? <p>Đang tải lớp…</p> :
            <select aria-label="Lớp mới" value={target} onChange={e => setTarget(Number(e.target.value))}>
                <option value={0}>{options.permanent.options.length ? 'Chọn lớp đang học' : 'Chưa có lớp phù hợp'}</option>
                {options.permanent.options.map(c => <option key={c.class_id} value={c.class_id} disabled={c.is_full}>
                    {c.class_name}{c.is_full ? ' · Đã đầy' : ''}
                </option>)}
            </select>)}
        {action === 'promote' && <p>Chỉ đăng nhập được với vai trò trợ giảng bằng số cũ. Các phiên học sinh sẽ bị thu hồi. Lịch sử học tập được giữ lại. Thao tác này không thể hoàn tác tại đây.</p>}
        {action === 'unlock' && <p>Cho phép đăng nhập lại bằng tài khoản học sinh?</p>}
        {action === 'resume' && <p>Chuyển học sinh về trạng thái chưa xếp lớp?</p>}
        <div>
            <button className={secondaryButton} disabled={busy} onClick={close}>{password ? 'Đã lưu mật khẩu' : 'Đóng'}</button>
            {!done && !error && !restricted && (action
                ? <button className={primaryButton} disabled={busy || (action === 'assign' && !target)} onClick={confirm}>
                    {busy ? 'Đang xử lý…' : 'Xác nhận ' + labels[action].toLowerCase()}</button>
                : <>
                    {admin && !person.locked && (person.finished || person.withdrawn) &&
                        <button className={secondaryButton} onClick={() => setAction('promote')}>{labels.promote}</button>}
                    <button className={primaryButton} onClick={() => setAction(next)}>{labels[next]}</button>
                </>)}
        </div>
    </dialog>
}
