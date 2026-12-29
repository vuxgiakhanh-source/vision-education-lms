import { Bell, BookOpen, CalendarDays, Check, CheckCheck, ClipboardList, GraduationCap, X } from 'lucide-react'
import type { MouseEvent } from 'react'
import type { Notice, useNotificationHistory } from './NotificationHistory'
import { PushToggle, type usePush } from './PushToggle'

const panel = [
    'fixed inset-auto top-[calc(4.35*var(--student-unit,16px))] right-[max(12px,var(--page-pad,20px))] m-0',
    'w-[min(412px,100vw_-_24px)] max-h-[min(660px,100dvh_-_96px)] rounded-[20px] border border-[#dce5f2] bg-white p-0',
    'text-[14px] leading-[1.45] tracking-[-.01em] text-[#152f52] shadow-[0_18px_54px_#132e561f,0_3px_10px_#132e560d]',
    'flex-col [&:popover-open]:flex [@media(max-width:500px)]:right-[12px] [@media(max-width:500px)]:rounded-[16px]',
    '[&_:is(a,button):focus-visible]:outline-2 [&_:is(a,button):focus-visible]:outline-offset-[-2px] [&_:is(a,button):focus-visible]:outline-[#136cda]',
].join(' ')
const button = 'inline-flex min-h-[36px] items-center justify-center gap-[5px] text-[13px] font-semibold'
const filter = button + ' rounded-[18px] px-[11px] text-[#546781] hover:underline aria-pressed:bg-[#e7f1ff] aria-pressed:text-[#095abe] [@media(max-width:500px)]:px-[8px]'
const action = button + ' text-[#0c60bc] hover:underline'
const message = 'grid justify-items-center gap-3 px-[18px] py-[42px] text-center text-[#536b8d]'
const dot = [
    button, 'absolute top-[7px] right-1 w-[36px] text-[#0964cf] before:size-2 before:rounded-[50%] before:bg-[#1777e9]',
    'hover:before:hidden focus-visible:before:hidden [&_svg]:hidden hover:[&_svg]:block focus-visible:[&_svg]:block',
].join(' ')

const groups = {
    schedule: [CalendarDays, 'Lịch học', 'text-[#155fc1] bg-[#deebff]'],
    exams: [ClipboardList, 'Phòng thi', 'text-[#a3540a] bg-[#ffeed4]'],
    materials: [BookOpen, 'Tài liệu', 'text-[#047564] bg-[#d9f5ed]'],
    scores: [GraduationCap, 'Kết quả học tập', 'text-[#7142b6] bg-[#eee5ff]'],
} as const

const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' })
const hour = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit' })
const stamp = new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric',
})

export function noticeTime(value: string) {
    const date = new Date(value)
    const today = new Date()
    if (day.format(date) === day.format(today)) return 'Hôm nay · ' + hour.format(date)
    if (day.format(date) === day.format(today.getTime() - 86400000)) return 'Hôm qua · ' + hour.format(date)
    return stamp.format(date)
}

function groupFor(topic: string) {
    if (topic === 'monitor' || topic === 'integrity') return 'exams'
    if (topic === 'directory') return 'scores'
    if (topic === 'questions') return 'materials'
    if (topic === 'materials' || topic === 'exams') return topic
    return ['scores', 'score_reminder', 'practice'].includes(topic) ? 'scores' : 'schedule'
}

/** Cách hiện một tin, dùng chung cho chuông và dải tin trên Trang chủ. */
export function noticeView(row: Notice, links: ReturnType<typeof useNotificationHistory>['links'], teacher = false) {
    const link = links[row.topic]
    if (!link) return null
    const group = groupFor(row.topic)
    const [Icon, name, colors] = groups[group]
    return {
        Icon, colors,
        title: row.title || (teacher && group === 'schedule' ? 'Lịch dạy' : name),
        text: row.body || link[0],
        href: row.href?.startsWith(teacher ? '/teacher-' : '/student-') ? row.href : link[1],
    }
}

/** Đánh dấu đã đọc xong mới chuyển trang, để số trên chuông đúng ở trang sau. */
export async function openNotice(event: MouseEvent<HTMLAnchorElement>, row: Notice, mark: (id: number) => Promise<boolean>) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    const { href } = event.currentTarget
    const popup = event.currentTarget.closest<HTMLElement>('[popover]')
    if (!row.is_read) await mark(row.id)
    if (popup?.matches(':popover-open')) popup.hidePopover()
    window.location.assign(href)
}

export function NotificationBadge({ count = 0, className = 'top-0 left-1/2 border-2 border-white' }: { count?: number; className?: string }) {
    if (!count) return null
    return <span className={'absolute flex h-[19px] min-w-[19px] items-center justify-center rounded-full bg-[#e5202e] px-[4px] text-[11px] leading-none font-bold tracking-normal text-white tabular-nums ' + className} aria-hidden="true">
        {count > 99 ? '99+' : count}
    </span>
}

export function NotificationPopover({ id, history, push, teacher = false }: {
    id: string; teacher?: boolean; history: ReturnType<typeof useNotificationHistory>; push: ReturnType<typeof usePush>
}) {
    const { onlyUnread, filterUnread } = history
    const { data, links, failed, retry, mark, markAll, saving, saveFailed, older, latest } = history
    const rows = data?.items
    return (
        <section id={id} className={panel} popover="auto"
            onToggle={event => { if (event.newState === 'closed') filterUnread(false) }}
            aria-label={teacher ? 'Thông báo giáo viên' : 'Thông báo của em'}>
            <div className="flex flex-none items-center justify-between pt-[14px] pr-[14px] pb-[5px] pl-[20px]">
                <h2 className="text-[21px] font-[750] tracking-[-.035em]">Thông báo</h2>
                <button className={button + ' w-[36px] rounded-[50%] text-[#546781] hover:bg-[#edf3fb]'} aria-label="Đóng thông báo" popoverTarget={id} popoverTargetAction="hide"><X size={19} /></button>
            </div>
            <div className="flex flex-none items-center gap-[2px] border-b border-[#e5ebf4] pr-[18px] pb-[11px] pl-[12px] [@media(max-width:500px)]:pr-3 [@media(max-width:500px)]:pl-2">
                <button className={filter} aria-pressed={!onlyUnread} onClick={() => filterUnread(false)}>Tất cả</button>
                <button className={filter} aria-pressed={onlyUnread} onClick={() => filterUnread(true)}>Chưa đọc</button>
                {!!history.unread && markAll && <button className={action + ' ml-auto [@media(max-width:360px)]:[&_svg]:hidden'} disabled={saving} onClick={markAll}>
                    <CheckCheck size={16} />Đọc tất cả
                </button>}
            </div>
            <PushToggle push={push} />
            {saveFailed && <p className={message} role="alert">Chưa lưu được trạng thái. Vui lòng thử lại.</p>}
            {failed ? <p className={message} role="alert">Chưa tải được thông báo. <button className={button + ' text-[#0c60bc]'} onClick={retry}>Thử lại</button></p>
                : !data ? <p className={message} role="status">Đang tải thông báo…</p>
                : !rows?.length && <div className={message}><Bell size={28} />
                    {onlyUnread ? history.unread ? 'Trang này không còn thông báo chưa đọc.' : 'Đã đọc hết thông báo.'
                        : 'Chưa có thông báo.'}</div>}
            <ul className="m-0 overflow-y-auto overscroll-contain p-0 [scrollbar-width:thin]" key={String(onlyUnread) + data?.items.at(-1)?.id}>
                {rows?.map(row => {
                    const view = noticeView(row, links, teacher)
                    if (!view) return null
                    const { Icon, colors, title, text, href } = view
                    return <li className="relative flex items-start not-first:border-t not-first:border-[#eaf0f7] data-[unread=true]:bg-[#f4f8ff] hover:bg-[#edf4fe]!" key={row.id} data-unread={!row.is_read}>
                        <a className="flex w-full gap-[12px] py-[15px] pr-[40px] pl-[18px] wrap-anywhere text-inherit [@media(max-width:500px)]:gap-[10px] [@media(max-width:500px)]:pl-[13px]" href={href} onClick={event => void openNotice(event, row, mark)}>
                            <span className={`grid size-[39px] flex-none place-items-center rounded-[13px] ${colors}`} aria-hidden="true"><Icon size={20} strokeWidth={1.85} /></span>
                            <div>
                                <strong className={`block text-[14px] ${row.is_read ? 'font-[650]' : 'font-[750]'}`}>{title}</strong>
                                <p className="mt-[3px] mb-[5px] text-[13.5px] text-[#405775]">{text}</p>
                                <time className="block text-[12px] text-[#60738e] tabular-nums" dateTime={row.created_at}>{noticeTime(row.created_at)}</time>
                            </div>
                        </a>
                        {!row.is_read && <button className={dot} aria-label={'Đánh dấu đã đọc · ' + title}
                            title="Đánh dấu đã đọc" disabled={saving} onClick={() => mark(row.id)}><Check size={16} /></button>}
                    </li>
                })}
            </ul>
            {(older || latest) && <div className="flex flex-none items-center justify-evenly border-t border-[#e5ebf4] p-[6px]">
                {latest && <button className={action} onClick={latest}>Mới nhất</button>}
                {older && <button className={action} onClick={older}>Xem cũ hơn</button>}
            </div>}
        </section>
    )
}
