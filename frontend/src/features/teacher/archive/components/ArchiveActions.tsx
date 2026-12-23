import { useEffect, useRef, useState } from 'react'
import { isAxiosError } from 'axios'
import { masked, placement, statuses, updateStudent, type Former } from '../services/archiveService'
import s from './Archive.module.css'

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

    return <dialog ref={dialog} className={s.dialog} aria-labelledby="archive-person"
        onCancel={e => { e.preventDefault(); if (!busy && !password) close() }}>
        <h2 id="archive-person">{person.name}</h2>
        <p>HS{person.id} · {masked(person.phone)} · Khối {person.grade}</p>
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
            <button disabled={busy} onClick={close}>{password ? 'Đã lưu mật khẩu' : 'Đóng'}</button>
            {!done && !error && !restricted && (action
                ? <button disabled={busy || (action === 'assign' && !target)} onClick={confirm}>
                    {busy ? 'Đang xử lý…' : 'Xác nhận ' + labels[action].toLowerCase()}</button>
                : <>
                    {admin && !person.locked && (person.finished || person.withdrawn) &&
                        <button onClick={() => setAction('promote')}>{labels.promote}</button>}
                    <button onClick={() => setAction(next)}>{labels[next]}</button>
                </>)}
        </div>
    </dialog>
}
