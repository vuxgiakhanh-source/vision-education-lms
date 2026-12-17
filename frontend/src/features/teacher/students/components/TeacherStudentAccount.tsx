import { useEffect, useRef, useState } from 'react'
import { isAxiosError } from 'axios'
import { getStudentAccount, resetStudentPassword, setStudentAccountActive, updateLoginPhone, type StudentAccount } from '../services/studentAccountService'

export function TeacherStudentAccount({ studentId, onPhoneChanged }: { studentId: number; onPhoneChanged?: (phone: string) => void }) {
    const [account, setAccount] = useState<StudentAccount>()
    const [phone, setPhone] = useState('')
    const [loadFailed, setLoadFailed] = useState(false)
    const [retry, setRetry] = useState(0)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const [message, setMessage] = useState('')
    const saving = useRef(false)

    useEffect(() => {
        const controller = new AbortController()
        getStudentAccount(studentId, controller.signal).then(data => {
            if (controller.signal.aborted) return
            setAccount(data)
            setPhone(data.phone_number)
        }).catch(() => {
            if (!controller.signal.aborted) setLoadFailed(true)
        })
        return () => controller.abort()
    }, [studentId, retry])

    async function save(action: () => Promise<StudentAccount>, success: string) {
        if (saving.current) return
        saving.current = true
        setBusy(true)
        setError('')
        setMessage('')
        try {
            const updated = await action()
            if (updated.phone_number !== account?.phone_number) onPhoneChanged?.(updated.phone_number)
            setAccount(updated)
            setPhone(updated.phone_number)
            setMessage(success)
        } catch (err) {
            const detail = isAxiosError<{ detail?: unknown }>(err) ? err.response?.data?.detail : undefined
            setError(typeof detail === 'string' ? detail : 'Không cập nhật được tài khoản. Vui lòng thử lại.')
        } finally {
            saving.current = false
            setBusy(false)
        }
    }

    if (loadFailed) return <p className="profile-panel-copy" role="alert">Không tải được tài khoản.{' '}
        <button className="underline" onClick={() => { setLoadFailed(false); setRetry(value => value + 1) }}>Thử lại</button>
    </p>
    if (!account) return <p className="profile-panel-copy" role="status">Đang tải tài khoản…</p>

    return <div className="profile-account">
        <p><strong>Trạng thái</strong> {account.is_active ? 'Đang hoạt động' : 'Đã khóa'}
            {account.must_change_password && ' · Cần đổi mật khẩu khi đăng nhập'}</p>
        <form onSubmit={event => {
            event.preventDefault()
            if (phone === account.phone_number || !window.confirm('Đổi số điện thoại đăng nhập và yêu cầu học sinh đăng nhập lại?')) return
            void save(() => updateLoginPhone(studentId, phone), 'Đã đổi số điện thoại đăng nhập.')
        }}>
            <label>Số điện thoại đăng nhập
                <input type="tel" value={phone} onChange={event => setPhone(event.target.value)} required
                    disabled={busy} pattern="0[0-9]{9}" inputMode="numeric" title="Nhập 10 chữ số bắt đầu bằng 0" />
            </label>
            <button type="submit" disabled={busy || phone === account.phone_number}>Lưu số điện thoại</button>
        </form>
        <div className="profile-account-actions">
            <button type="button" disabled={busy} onClick={() => {
                if (window.confirm('Đặt lại mật khẩu về 1 và yêu cầu học sinh đăng nhập lại?')) {
                    void save(() => resetStudentPassword(studentId), 'Đã đặt lại mật khẩu về 1.')
                }
            }}>Đặt lại mật khẩu</button>
            <button type="button" disabled={busy} onClick={() => {
                if (!account.is_active || window.confirm('Khóa quyền đăng nhập của học sinh này?')) {
                    void save(() => setStudentAccountActive(studentId, !account.is_active), account.is_active ? 'Đã khóa tài khoản.' : 'Đã mở khóa tài khoản.')
                }
            }}>{account.is_active ? 'Khóa tài khoản' : 'Mở khóa tài khoản'}</button>
        </div>
        {error && <p role="alert" className="profile-account-error">{error}</p>}
        {(busy || message) && <p role="status">{busy ? 'Đang lưu…' : message}</p>}
    </div>
}
