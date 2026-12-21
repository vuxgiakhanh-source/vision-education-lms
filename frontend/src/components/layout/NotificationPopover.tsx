import { Bell, BookOpen, CalendarDays, Check, CheckCheck, ClipboardList, GraduationCap, X } from 'lucide-react'
import type { useNotificationHistory } from './NotificationHistory'
import s from './NotificationPopover.module.css'

const groups = {
    schedule: [CalendarDays, 'Lịch học'],
    exams: [ClipboardList, 'Phòng thi'],
    materials: [BookOpen, 'Tài liệu'],
    scores: [GraduationCap, 'Kết quả học tập'],
} as const

const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' })
const hour = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit' })
const stamp = new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric',
})

function noticeTime(value: string) {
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

export function NotificationPopover({ id, history, teacher = false }: { id: string; teacher?: boolean; history: ReturnType<typeof useNotificationHistory> }) {
    const { onlyUnread, filterUnread } = history
    const { data, links, failed, retry, mark, saving, saveFailed, older, latest } = history
    const unread = data?.items.filter(item => !item.is_read) ?? []
    const rows = data?.items
    return (
        <section id={id} className={s.panel} popover="auto"
            onToggle={event => { if (event.newState === 'closed') filterUnread(false) }}
            aria-label={teacher ? 'Thông báo giáo viên' : 'Thông báo của em'}>
            <div className={s.heading}>
                <h2>Thông báo</h2>
                <button aria-label="Đóng thông báo" popoverTarget={id} popoverTargetAction="hide"><X size={19} /></button>
            </div>
            <div className={s.tools}>
                <button aria-pressed={!onlyUnread} onClick={() => filterUnread(false)}>Tất cả</button>
                <button aria-pressed={onlyUnread} onClick={() => filterUnread(true)}>Chưa đọc</button>
                {unread.length > 0 && <button className={s.mark} disabled={saving} onClick={() => mark(unread.map(item => item.id))}>
                    <CheckCheck size={16} />{older || latest ? 'Đọc trang này' : 'Đọc tất cả'}
                </button>}
            </div>
            {saveFailed && <p role="alert">Chưa lưu được trạng thái. Vui lòng thử lại.</p>}
            {failed ? <p role="alert">Chưa tải được thông báo. <button onClick={retry}>Thử lại</button></p>
                : !data ? <p role="status">Đang tải thông báo…</p>
                : !rows?.length && <div className={s.empty}><Bell size={28} />
                    {onlyUnread ? history.unread ? 'Trang này không còn thông báo chưa đọc.' : 'Đã đọc hết thông báo.'
                        : 'Chưa có thông báo.'}</div>}
            <ul key={String(onlyUnread) + data?.items.at(-1)?.id}>
                {rows?.map(row => {
                    const link = links[row.topic]
                    if (!link) return null
                    const group = groupFor(row.topic)
                    const [Icon, name] = groups[group]
                    const title = row.title || (teacher && group === 'schedule' ? 'Lịch dạy' : name)
                    const href = row.href?.startsWith(teacher ? '/teacher-' : '/student-') ? row.href : link[1]
                    return <li key={row.id} data-unread={!row.is_read}>
                        <a href={href} onClick={async event => {
                            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
                            event.preventDefault()
                            const popup = event.currentTarget.closest<HTMLElement>('[popover]')
                            if (!row.is_read) await mark([row.id])
                            if (popup?.matches(':popover-open')) popup.hidePopover()
                            window.location.assign(href)
                        }}>
                            <span className={s[group]} aria-hidden="true"><Icon size={20} strokeWidth={1.85} /></span>
                            <div>
                                <strong>{title}</strong>
                                <p>{row.body || link[0]}</p>
                                <time dateTime={row.created_at}>{noticeTime(row.created_at)}</time>
                            </div>
                        </a>
                        {!row.is_read && <button className={s.dot} aria-label={'Đánh dấu đã đọc · ' + title}
                            title="Đánh dấu đã đọc" disabled={saving} onClick={() => mark([row.id])}><Check size={16} /></button>}
                    </li>
                })}
            </ul>
            {(older || latest) && <div className={s.pages}>
                {latest && <button onClick={latest}>Mới nhất</button>}
                {older && <button onClick={older}>Xem cũ hơn</button>}
            </div>}
        </section>
    )
}
