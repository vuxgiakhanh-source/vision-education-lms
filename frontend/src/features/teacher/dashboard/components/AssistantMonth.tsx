import { summaryArrow } from '../../../../components/selectArrowClasses'
import { RetryButton } from '../../../../components/RetryButton'
import { ArrowLeftRight, CalendarClock, CircleCheck, UserRoundCheck } from 'lucide-react'
import { useTeacherScheduleData } from '../../schedule/services/useTeacherScheduleData'
import { loadMonth, shiftLabel } from '../../schedule/shift_transfers/services/shiftService'

export function AssistantMonth({ today, now }: { today: string; now: number }) {
    const { data, failed, retry } = useTeacherScheduleData(false, today, loadMonth)
    if (failed) return <p role="alert">Chưa tải được chấm công. <RetryButton onClick={retry} /></p>
    if (!data) return <p role="status">Đang tải chấm công…</p>
    const completed = data.shifts.filter(s => Date.parse(s.end) <= now + data.offset)
    const rows = [
        { title: 'Đã tính công', value: Math.max(data.completed, completed.length), icon: CircleCheck, color: 'text-emerald-700 bg-emerald-50' },
        { title: 'Ca còn lại', value: data.shifts.length - completed.length, icon: CalendarClock, color: 'text-blue-700 bg-blue-50' },
        { title: 'Đã làm thay', value: completed.filter(s => s.kind === 'cover').length, icon: UserRoundCheck, color: 'text-violet-700 bg-violet-50' },
        { title: 'Đã làm sau đổi ca', value: completed.filter(s => s.kind === 'swap').length, icon: ArrowLeftRight, color: 'text-amber-800 bg-amber-50' },
    ]
    return <div className="space-y-3 py-2">
        <div className="grid grid-cols-2 gap-2">
            {rows.map(({ title, value, icon: Icon, color }) => <div key={title} className={'rounded-2xl p-3 ' + color}>
                <div className="flex items-center gap-2 text-sm font-semibold"><Icon size={17} className="shrink-0" />{title}</div>
                <strong className="mt-1 block text-xl">{value} ca</strong>
            </div>)}
        </div>
        <p className="text-sm text-slate-600">Tự tính khi kết thúc buổi, bao gồm ca đổi và làm thay.</p>
        {data.shifts.length ? <details>
            <summary className={`${summaryArrow} text-sm font-bold text-blue-700`}>Chi tiết {data.shifts.length} ca tháng {data.month.split('-').reverse().join('/')}</summary>
            <ul className="max-h-52 divide-y divide-blue-100 overflow-y-auto text-sm">
                {data.shifts.map(s => <li key={s.id} className="flex flex-wrap justify-between gap-1 py-2">
                    <span>{shiftLabel(s)} {s.kind === 'cover' ? ' · Làm thay' : s.kind === 'swap' ? ' · Đổi ca' : ''}</span>
                    {Date.parse(s.end) <= now + data.offset ? <b className="text-emerald-700">Đã tính</b> : 'Chưa tính'}
                </li>)}
            </ul>
        </details> : <p className="text-sm">Bạn chưa được phân công ca nào trong tháng.</p>}
    </div>
}
