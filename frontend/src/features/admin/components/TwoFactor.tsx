import Image from 'next/image'
import { useState, type FormEvent } from 'react'
import { LockKeyhole } from 'lucide-react'
import { setAccessToken } from '../../auth/session/accessToken'
import { adminApi, message, useRead } from '../services/admin'
import { button, panel, primary, secondary, Title } from './Widgets'

type Status = { enabled: boolean; recovery_left: number }
type Setup = { secret: string; uri: string; qr: string }

const field = 'mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-base focus-visible:outline-2 focus-visible:outline-blue-700'
const text = 'text-sm leading-6 text-slate-600'

export function TwoFactor() {
    const [reload, setReload] = useState(0)
    const { data: status, error: loadError } = useRead<Status>('/admin/two-factor', reload)
    const [setup, setSetup] = useState<Setup>()
    const [codes, setCodes] = useState<string[]>()
    const [password, setPassword] = useState('')
    const [code, setCode] = useState('')
    const [error, setError] = useState('')
    const [busy, setBusy] = useState(false)

    async function run(event: FormEvent, action: () => Promise<void>) {
        event.preventDefault()
        if (busy) return
        setBusy(true)
        setError('')
        try {
            await action()
            setPassword('')
            setCode('')
        } catch (reason) {
            setError(message(reason))
        } finally {
            setBusy(false)
        }
    }

    const start = async () => {
        setSetup((await adminApi.post<Setup>('/admin/two-factor/setup', { password })).data)
    }
    const confirm = async () => {
        const { data } = await adminApi.post<{ recovery_codes: string[]; access_token: string }>('/admin/two-factor/confirm', { code })
        // Các phiên cũ đã bị thu hồi, phiên này tiếp tục bằng token mới.
        setAccessToken(data.access_token)
        setSetup(undefined)
        setCodes(data.recovery_codes)
    }
    const disable = async () => {
        await adminApi.post('/admin/two-factor/disable', { password, code })
        setReload(value => value + 1)
    }

    const passwordInput = (
        <label className="mt-3 block text-sm font-semibold">Mật khẩu hiện tại
            <input type="password" autoComplete="current-password" required value={password}
                onChange={event => setPassword(event.target.value)} className={field} />
        </label>
    )
    const codeInput = (label: string) => (
        <label className="mt-3 block text-sm font-semibold">{label}
            <input autoComplete="one-time-code" required maxLength={32} value={code}
                onChange={event => setCode(event.target.value)} className={field} />
        </label>
    )
    const problem = error && <p role="alert" className="mt-3 text-sm font-semibold text-red-700">{error}</p>

    return (
        <section className={panel}>
            <Title icon={LockKeyhole}>Xác thực hai lớp</Title>
            {codes ? (
                <>
                    <p className={text}><strong className="text-emerald-700">Đã bật.</strong> Lưu các mã khôi phục này ngay, chúng chỉ hiện một lần. Mỗi mã dùng được một lần khi mất điện thoại.</p>
                    <ul className="my-3 grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-3 text-center font-mono text-sm">
                        {codes.map(item => <li key={item}>{item}</li>)}
                    </ul>
                    <button type="button" className={button + ' w-full ' + primary}
                        onClick={() => { setCodes(undefined); setReload(value => value + 1) }}>Tôi đã lưu các mã</button>
                </>
            ) : setup ? (
                <form onSubmit={event => run(event, confirm)}>
                    <p className={text}>Quét mã bằng ứng dụng xác thực (Google Authenticator, Microsoft Authenticator…), rồi nhập 6 số đang hiện.</p>
                    <Image unoptimized src={setup.qr} alt="Mã QR để thêm Vision Education vào ứng dụng xác thực" width={208} height={208} className="mx-auto my-3 size-52" />
                    <p className={text}>Đang dùng chính điện thoại này? <a href={setup.uri} className="font-semibold text-blue-700 underline">Mở ứng dụng xác thực</a> hoặc nhập khóa:</p>
                    <p className="mt-1 rounded-lg bg-slate-50 p-2 text-center font-mono text-sm break-all">{setup.secret}</p>
                    {codeInput('Mã 6 số')}
                    {problem}
                    <div className="mt-3 flex gap-2">
                        <button type="button" className={button + ' flex-1 ' + secondary}
                            onClick={() => { setSetup(undefined); setCode(''); setError('') }}>Hủy</button>
                        <button disabled={busy} className={button + ' flex-1 ' + primary}>{busy ? 'Đang kiểm tra…' : 'Bật'}</button>
                    </div>
                </form>
            ) : !status ? <p className={text} role="status">{loadError ?? 'Đang tải…'}</p> : status.enabled ? (
                <form onSubmit={event => run(event, disable)}>
                    <p className={text}><strong className="text-emerald-700">Đang bật.</strong> Còn {status.recovery_left} mã khôi phục. Muốn đổi điện thoại hoặc tạo mã mới, hãy tắt rồi bật lại.</p>
                    <details className="mt-2">
                        <summary className="min-h-11 cursor-pointer content-center text-sm font-semibold text-blue-700">Tắt xác thực hai lớp</summary>
                        {passwordInput}
                        {codeInput('Mã 6 số hoặc mã khôi phục')}
                        {problem}
                        <button disabled={busy} className={button + ' mt-3 w-full ' + secondary}>{busy ? 'Đang tắt…' : 'Tắt'}</button>
                    </details>
                </form>
            ) : (
                <form onSubmit={event => run(event, start)}>
                    <p className={text}><strong className="text-amber-700">Chưa bật.</strong> Khi bật, đăng nhập admin cần thêm mã trên điện thoại. Người biết mật khẩu vẫn không vào được.</p>
                    {passwordInput}
                    {problem}
                    <button disabled={busy} className={button + ' mt-3 w-full ' + primary}>{busy ? 'Đang chuẩn bị…' : 'Thiết lập'}</button>
                </form>
            )}
        </section>
    )
}
