import { RetryButton } from '../../../../components/RetryButton'
import { confirmDialog } from '../../../../components/confirmDialog'
import { useEffect, useRef, useState } from 'react'
import { isAxiosError } from 'axios'
import { useLiveRevision } from '../../../../lib/useLiveRevision'
import { getStudentAccount, resetStudentPassword, setStudentAccountActive, updateLoginPhone, type StudentAccount } from '../services/studentAccountService'

export function TeacherStudentAccount({ studentId, onPhoneChanged }: { studentId: number; onPhoneChanged?: (phone: string) => void }) {
    const [account, setAccount] = useState<StudentAccount>()
    const [draft, setDraft] = useState<{ base: string; value: string }>()
    const phone = draft?.value ?? account?.phone_number ?? ''
    const conflict = !!draft && draft.base !== account?.phone_number
    const live = useLiveRevision(true, 'account', 'admin_access')
    const [loadFailed, setLoadFailed] = useState('')
    const [retry, setRetry] = useState(0)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const [message, setMessage] = useState<{ text: string; account: StudentAccount }>()
    const saving = useRef(false)

    useEffect(() => {
        if (busy) return
        const controller = new AbortController()
        getStudentAccount(studentId, controller.signal).then(data => {
            if (controller.signal.aborted || saving.current) return
            setAccount(data)
            setLoadFailed('')
        }).catch(error => {
            if (controller.signal.aborted) return
            const detail = isAxiosError(error) ? error.response?.data?.detail : undefined
            setLoadFailed(typeof detail === 'string' ? detail : 'Không tải được tài khoản.')
        })
        return () => controller.abort()
    }, [studentId, retry, live, busy])

    async function save(action: () => Promise<StudentAccount>, success: string) {
        if (saving.current) return
        saving.current = true
        setBusy(true)
        setError('')
        setMessage(undefined)
        try {
            const updated = await action()
            if (updated.phone_number !== account?.phone_number) onPhoneChanged?.(updated.phone_number)
            setAccount(updated)
            if (updated.phone_number === phone) setDraft(undefined)
            setMessage({ text: success, account: updated })
        } catch (err) {
            const detail = isAxiosError<{ detail?: unknown }>(err) ? err.response?.data?.detail : undefined
            setError(typeof detail === 'string' ? detail : 'Không cập nhật được tài khoản. Vui lòng thử lại.')
        } finally {
            saving.current = false
            setBusy(false)
        }
    }

    if (loadFailed) return <p className="profile-panel-copy" role="alert">{loadFailed}{' '}
        <RetryButton onClick={() => { setLoadFailed(''); setRetry(value => value + 1) }} />
    </p>
    if (!account) return <p className="profile-panel-copy" role="status">Đang tải tài khoản…</p>

    if (!account.can_manage) return <div className="profile-account">
        <p><strong>{account.full_name}</strong> · HS{studentId}</p>
        <p>Số đăng nhập {account.phone_number} · {account.is_active ? 'Đang hoạt động' : 'Đã khóa'}</p>
        <p>Bạn chỉ có quyền xem tài khoản.</p>
    </div>

    return <div className="profile-account">
        <p><strong>{account.full_name}</strong> · HS{studentId}</p>
        <p><strong>Trạng thái</strong> {account.is_active ? 'Đang hoạt động' : 'Đã khóa'}
            {account.must_change_password && ' · Cần đổi mật khẩu khi đăng nhập'}</p>
        <form onSubmit={async event => {
            event.preventDefault()
            if (conflict || phone === account.phone_number || !await confirmDialog('Đổi số điện thoại đăng nhập và yêu cầu học sinh đăng nhập lại?')) return
            void save(() => updateLoginPhone(studentId, phone, account.phone_number), 'Đã đổi số điện thoại đăng nhập.')
        }}>
            <label>Số điện thoại đăng nhập
                <input type="tel" value={phone} onChange={event => setDraft(event.target.value === account.phone_number
                    ? undefined : { base: draft?.base ?? account.phone_number, value: event.target.value })} required
                    disabled={busy} pattern="0[0-9]{9}" inputMode="numeric" title="Nhập 10 chữ số bắt đầu bằng 0" />
            </label>
            <button type="submit" disabled={busy || conflict || phone === account.phone_number}>Lưu số điện thoại</button>
        </form>
        {conflict && <p role="alert">Số đăng nhập đã đổi thành {account.phone_number}.{' '}
            <button type="button" disabled={busy} onClick={() => { setDraft(undefined); setError('') }}>Bỏ bản sửa</button>
        </p>}
        <div className="profile-account-actions">
            <button type="button" disabled={busy} onClick={async () => {
                if (await confirmDialog('Đặt lại mật khẩu về 1 và yêu cầu học sinh đăng nhập lại?')) {
                    void save(() => resetStudentPassword(studentId), 'Đã đặt lại mật khẩu về 1.')
                }
            }}>Đặt lại mật khẩu</button>
            <button type="button" disabled={busy} onClick={async () => {
                if (!account.is_active || await confirmDialog('Khóa quyền đăng nhập của học sinh này?')) {
                    void save(() => setStudentAccountActive(studentId, !account.is_active), account.is_active ? 'Đã khóa tài khoản.' : 'Đã mở khóa tài khoản.')
                }
            }}>{account.is_active ? 'Khóa tài khoản' : 'Mở khóa tài khoản'}</button>
        </div>
        {error && <p role="alert" className="profile-account-error">{error}</p>}
        {(busy || (message && message.account.is_active === account.is_active &&
            message.account.must_change_password === account.must_change_password &&
            message.account.phone_number === account.phone_number)) &&
            <p role="status">{busy ? 'Đang lưu…' : message?.text}</p>}
    </div>
}
