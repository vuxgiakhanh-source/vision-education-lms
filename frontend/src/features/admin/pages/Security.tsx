import Link from 'next/link'
import { useContext, useState } from 'react'
import { ArrowUpRight, BellRing, History, KeyRound, ShieldAlert, ShieldCheck, UserCog } from 'lucide-react'
import { PushToggle } from '../../../components/layout/PushToggle'
import { TwoFactor } from '../components/TwoFactor'
import { date, Load, panel, Title } from '../components/Widgets'
import { useMonitor } from '../services/useMonitor'
import { AdminContext } from '../services/workspace'
import type { SecurityEvent } from '../types/admin'

const rules = {
    login: { icon: KeyRound, label: 'Đăng nhập', detail: 'Cùng tài khoản sai mật khẩu ít nhất 10 lần trong 10 phút.' },
    denied: { icon: ShieldAlert, label: 'Truy cập bị từ chối', detail: 'Cùng tài khoản có ít nhất 5 thao tác bị từ chối trong 5 phút.' },
    rights: { icon: UserCog, label: 'Phân quyền', detail: 'Quyền của giáo viên hoặc trợ giảng vừa thay đổi.' },
}

function journal(event: SecurityEvent) {
    const params = new URLSearchParams()
    if (event.actor) params.set('actor', String(event.actor))
    if (event.kind === 'rights') params.set('action', 'Cập nhật cấu hình')
    else params.set('result', 'failed')
    if (event.kind === 'login') {
        params.set('action', 'Đăng nhập')
        params.set('query', event.target || '')
    }
    return '/admin/journal?' + params.toString()
}

export function Security({ refresh }: { refresh: number }) {
    const { push } = useContext(AdminContext)!
    // Cột phải không phụ thuộc luồng giám sát: luồng ngắt lúc vừa bật xác thực hai lớp thì mã khôi phục vẫn phải còn.
    return (
        <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
            <Alerts refresh={refresh} />
            <aside className="grid gap-4">
                <TwoFactor />
                <section className={panel}>
                    <Title icon={BellRing}>Thông báo điện thoại</Title>
                    <p className="mb-3 text-sm leading-6 text-slate-600">Nhận tin khi có cảnh báo mới, kể cả khi đóng LMS. Chi tiết chỉ hiển thị sau khi đăng nhập.</p>
                    {push.state === 'unsupported' ? <p className="text-sm text-slate-600">Chưa thể bật thông báo trên máy này.</p>
                        : <PushToggle push={push} />}
                    <Link href="/admin/journal" className="mt-3 inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-blue-700 hover:underline">
                        Xem toàn bộ nhật ký <ArrowUpRight size={16} />
                    </Link>
                </section>
            </aside>
        </div>
    )
}

function Alerts({ refresh }: { refresh: number }) {
    const [history, setHistory] = useState(false)
    const stream = useMonitor('60', refresh)
    const report = stream?.data
    if (!report) return <Load error={stream?.error} />
    const active = report.data.security ?? []
    const stale = !stream.live || report.security_stale !== false || !report.data.security
    const events = history ? report.security_history ?? [] : active
    const Status = stale || active.length ? ShieldAlert : ShieldCheck
    return (
        <section className={panel}>
            <div role="status" className="flex items-center gap-3 pb-4">
                <Status size={28} className={stale || active.length ? 'text-amber-700' : 'text-emerald-700'} />
                <div>
                    <h2 className="font-bold">{stale ? 'Đang chờ dữ liệu mới' : active.length
                        ? active.length + ' cảnh báo cần kiểm tra' : 'Chưa có cảnh báo đang hoạt động'}</h2>
                    <p className="text-sm text-slate-600">Lần kiểm tra gần nhất · {date(report.data.sweeperAt)}</p>
                </div>
            </div>
            <div className="flex flex-wrap gap-1 border-y border-slate-200 py-2">
                {['Đang theo dõi', '1 giờ qua'].map((label, index) => (
                    <button key={label} type="button" aria-pressed={history === Boolean(index)}
                        className="inline-flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm font-semibold text-slate-600 hover:bg-slate-50 aria-pressed:bg-blue-50 aria-pressed:text-blue-800"
                        onClick={() => setHistory(Boolean(index))}>
                        {index === 1 && <History size={16} aria-hidden="true" />}{label}
                    </button>
                ))}
            </div>
            {events.length ? (
                <ul className="divide-y divide-slate-200">
                    {events.map(event => {
                        const { icon: Icon, label } = rules[event.kind]
                        return (
                            <li key={event.key + event.at} className="flex items-start gap-3 py-4">
                                <Icon size={19} className="mt-1 text-blue-700" aria-hidden="true" />
                                <div className="flex-1">
                                    <div className="flex flex-wrap justify-between gap-1">
                                        <strong>{label}</strong>
                                        <time dateTime={event.at} className="text-sm text-slate-600">{date(event.at)}</time>
                                    </div>
                                    <p className="my-1 text-sm leading-6">{event.message}</p>
                                    <Link href={journal(event)} className="inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-blue-700 hover:underline">
                                        Đối chiếu nhật ký <ArrowUpRight size={16} />
                                    </Link>
                                </div>
                            </li>
                        )
                    })}
                </ul>
            ) : (
                <p className="py-7 text-sm text-slate-600">{stale ? 'Chưa thể xác nhận tình trạng hiện tại.'
                    : history ? 'Chưa ghi nhận cảnh báo mới trong giờ qua.' : 'Chưa có hoạt động nào đạt ngưỡng bên dưới.'}</p>
            )}
            <div className="border-t border-slate-200 pt-4">
                <h3 className="font-bold">Khi nào có cảnh báo?</h3>
                {Object.values(rules).map(rule => (
                    <p key={rule.label} className="mt-2 text-sm leading-6 text-slate-600">{rule.detail}</p>
                ))}
            </div>
        </section>
    )
}
