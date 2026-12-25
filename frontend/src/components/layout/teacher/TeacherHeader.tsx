'use client'

import { confirmDialog } from '../../confirmDialog'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useState } from 'react'
import { Bell, ChevronDown, Menu, Search } from 'lucide-react'
import { useAuthProfile } from '../../../features/auth/guards/AuthGuard'
import { clearPendingExamDrafts, readPendingDrafts } from '../../../features/teacher/exams/drafts/pendingDrafts'
import { signOut } from '../../../features/auth/session/accessToken'
import { TeacherSearchResults } from './TeacherSearchResults'
import { searchText } from '../../../lib/text'
import { NotificationBadge, NotificationPopover } from '../NotificationPopover'
import { useNotificationHistory } from '../NotificationHistory'
import { usePush } from '../PushToggle'

const teacherNotices = {
    integrity: ['Có sự kiện giám sát thi', '/teacher-exams'],
    monitor: ['Phòng thi có cập nhật', '/teacher-exams'],
    reports: ['Dữ liệu báo cáo có thay đổi', '/teacher-classes'],
    schedule: ['Lịch dạy có cập nhật', '/teacher-schedule'],
    directory: ['Danh sách học sinh có cập nhật', '/teacher-students'],
    materials: ['Kho tài liệu có cập nhật', '/teacher-materials'],
    questions: ['Ngân hàng câu hỏi đã thay đổi', '/teacher-materials?tab=questions'],
} as const

export function TeacherHeader({ menuOpen, onOpenMenu }: { menuOpen: boolean; onOpenMenu: () => void }) {
    const profile = useAuthProfile()
    const title = profile?.role === 'teaching_assistant' ? 'TG.' : 'GV.'
    const history = useNotificationHistory(profile?.id, teacherNotices)
    const push = usePush(history)
    const router = useRouter()
    const pathname = usePathname()
    const [search, setSearch] = useState('')
    const [searchOpen, setSearchOpen] = useState(false)
    const teacherName = profile?.full_name || 'Giáo viên'
    const initials = teacherName.trim().split(/\s+/).slice(-2).map(word => word[0]).join('').toUpperCase()
    const isExamPage = pathname === '/teacher-exams' || pathname.startsWith('/teacher-exams/')
    const placeholder = isExamPage ? 'Tìm theo tên kỳ thi…' : 'Tìm lớp, học sinh…'
    const query = searchText(search)

    async function logout() {
        if (profile) {
            const unsynced = readPendingDrafts(profile.id).length
            if (unsynced && !await confirmDialog(`Còn ${unsynced} thay đổi kỳ thi nháp chưa lưu lên hệ thống. Đăng xuất sẽ xóa chúng khỏi máy này. Vẫn đăng xuất?`)) return
            clearPendingExamDrafts(profile.id)
        }
        await signOut()
        router.replace('/login')
    }

    const iconButton = 'grid shrink-0 place-items-center rounded-full hover:bg-[#e6eef9] [@media(max-width:480px)]:w-8 [@media(max-width:480px)]:h-[2.2rem]'
    const popoverClass = 'fixed top-16 right-4 left-auto m-0 w-72 max-w-[calc(100vw-2rem)] rounded-2xl border border-[#e6edf7] bg-white p-4 text-[#091a38] shadow-[0_12px_24px_#21457918]'

    return (
    <header className="relative z-10 flex min-h-[62px] items-center justify-between gap-2.5 bg-[#f2f5fb] px-3 lg:px-[var(--teacher-header-gutter)] [zoom:var(--chrome-scale,1)] py-1 text-[#091a38] max-[480px]:min-h-[54px] [@media(max-width:480px)]:px-[.72rem] [@media(max-width:480px)]:gap-[.45rem]">
        <button type="button" aria-label="Mở menu" aria-controls="teacher-mobile-menu" aria-expanded={menuOpen} className={`${iconButton} size-10 lg:hidden`} onClick={onOpenMenu}>
            <Menu size={21} aria-hidden="true" />
        </button>
        <div className="relative min-w-0 flex-1 lg:max-w-[39.2rem]" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setSearchOpen(false) }}>
            <form role="search" className="flex min-h-12 items-center gap-[.86rem] rounded-full border border-[#e4ecf8] bg-[#fbfcfe] px-[1.07rem] text-[#314d72] shadow-[0_5px_12px_#274a7808] focus-within:border-[#8cb8ef] [@media(max-width:480px)]:min-h-[2.55rem] [@media(max-width:480px)]:gap-[.4rem] [@media(max-width:480px)]:px-[.62rem]" onSubmit={event => {
                event.preventDefault()
                if (isExamPage) {
                    const searchParams = new URLSearchParams()
                    if (search.trim()) searchParams.set('q', search.trim())
                    const preview = new URLSearchParams(window.location.search).get('preview')
                    if (preview !== null) searchParams.set('preview', preview)
                    router.push('/teacher-exams?' + searchParams.toString())
                } else {
                    setSearchOpen(true)
                }
            }}>
                <Search className="size-[1.43rem] shrink-0 [@media(max-width:480px)]:size-[1.05rem]" strokeWidth={1.8} aria-hidden="true" />
                <input type="search" aria-label="Tìm kiếm" value={search} onChange={event => { setSearch(event.target.value); setSearchOpen(true) }} onFocus={() => setSearchOpen(true)} onKeyDown={event => { if (event.key === 'Escape') setSearchOpen(false) }} className="min-w-0 flex-1 bg-transparent py-[.55rem] text-[.97rem] leading-[1.5] tracking-[-.04em] outline-none placeholder:text-[#526a8b] [@media(max-width:480px)]:text-[.83rem]" placeholder={placeholder} />
            </form>
            {!isExamPage && searchOpen && query && (
                <TeacherSearchResults query={query} close={() => { setSearchOpen(false); setSearch('') }} />
            )}
        </div>
        <div data-teacher-header-actions className="flex shrink-0 items-center gap-[.45rem] lg:gap-[1.65rem]">
            <button type="button" aria-label={history.unread ? `Thông báo, ${history.unread} chưa đọc` : 'Thông báo'} popoverTarget="teacher-notifications" className={`relative ${iconButton} size-[2.65rem]`}>
                <Bell className="size-[26px] max-[480px]:size-5" strokeWidth={1.8} aria-hidden="true" />
                <NotificationBadge count={history.unread} />
            </button>
            <button type="button" popoverTarget="teacher-profile" aria-label={`Tài khoản ${teacherName}`} className="flex items-center gap-[.45rem] lg:gap-[.8rem]">
                <span aria-hidden="true" className="grid size-[3.05rem] place-items-center rounded-full bg-[linear-gradient(145deg,#e2eafb,#f2f5fc)] text-[1.23rem] font-extrabold tracking-[-.08em] text-[#153568] [@media(max-width:480px)]:size-[2.35rem] [@media(max-width:480px)]:text-[.98rem]">{initials}</span>
                <strong className="hidden whitespace-nowrap text-[1.02rem] font-extrabold tracking-[-.045em] sm:inline">{title} {teacherName}</strong>
                <ChevronDown size={13} className="hidden sm:block" aria-hidden="true" />
            </button>
            <NotificationPopover id="teacher-notifications" history={history} push={push} teacher />
            <div id="teacher-profile" popover="auto" className={popoverClass}>
                <h2 className="font-bold">{title} {teacherName}</h2>
                <p className="mt-1 text-sm text-[#536b8d]">{profile?.role === 'teaching_assistant' ? 'Trợ giảng' : 'Giáo viên'}</p>
                <Link href="/change-password" className="mt-3 block rounded-md px-2 py-1 text-sm font-semibold text-[#18365b] hover:bg-[#eef3fa]">Đổi mật khẩu</Link>
                <button type="button" onClick={logout} className="block rounded-md px-2 py-1 text-sm font-semibold text-[#941a35] hover:bg-[#f9e2ec]">Đăng xuất</button>
            </div>
        </div>
    </header>
    )
}
