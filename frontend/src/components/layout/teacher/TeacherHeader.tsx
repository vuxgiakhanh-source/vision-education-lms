'use client'

import { usePathname, useRouter } from 'next/navigation'
import { useState } from 'react'
import { Bell, ChevronDown, Menu, Search } from 'lucide-react'
import { useAuthProfile } from '../../../features/auth/guards/AuthGuard'
import { clearPendingExamDrafts, readPendingDrafts } from '../../../features/teacher/exams/drafts/pendingDrafts'
import { signOut } from '../../../features/auth/session/accessToken'
import { TeacherSearchResults } from './TeacherSearchResults'
import { searchText } from '../../../lib/text'
import { useLiveNotices } from '../../../lib/useLiveRevision'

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
    const { notices, clear } = useLiveNotices(Boolean(profile), teacherNotices)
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
            if (unsynced && !window.confirm(`Còn ${unsynced} thay đổi kỳ thi nháp chưa lưu lên hệ thống. Đăng xuất sẽ xóa chúng khỏi máy này. Vẫn đăng xuất?`)) return
            clearPendingExamDrafts(profile.id)
        }
        await signOut()
        router.replace('/login')
    }

    const iconButton = 'grid size-10 shrink-0 place-items-center rounded-full hover:bg-[#e6eef9] max-[480px]:size-8'
    const popoverClass = 'fixed top-16 right-4 left-auto m-0 w-72 max-w-[calc(100vw-2rem)] rounded-2xl border border-[#e6edf7] bg-white p-4 text-[#091a38] shadow-[0_12px_24px_#21457918]'

    return (
    <header className="relative z-10 flex min-h-[62px] items-center justify-between gap-2.5 bg-[#f2f5fb] px-[clamp(1rem,1.48vw+0.38rem,1.93rem)] py-1 text-[#091a38] max-lg:px-3 max-[480px]:min-h-[54px] max-[480px]:gap-1.5">
        <button type="button" aria-label="Mở menu" aria-controls="teacher-mobile-menu" aria-expanded={menuOpen} className={`${iconButton} lg:hidden`} onClick={onOpenMenu}>
            <Menu size={21} aria-hidden="true" />
        </button>
        <div className="relative min-w-0 flex-1 lg:max-w-[39.2rem]" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setSearchOpen(false) }}>
            <form role="search" className="flex min-h-12 items-center gap-3.5 rounded-full border border-[#e4ecf8] bg-[#fbfcfe] px-[17px] text-[#314d72] shadow-[0_5px_12px_#274a7808] focus-within:border-[#8cb8ef] max-[480px]:min-h-10 max-[480px]:gap-1.5 max-[480px]:px-2.5" onSubmit={event => {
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
                <Search className="size-[23px] shrink-0 max-[480px]:size-4" strokeWidth={1.8} aria-hidden="true" />
                <input type="search" aria-label="Tìm kiếm" value={search} onChange={event => { setSearch(event.target.value); setSearchOpen(true) }} onFocus={() => setSearchOpen(true)} onKeyDown={event => { if (event.key === 'Escape') setSearchOpen(false) }} className="min-w-0 flex-1 bg-transparent py-2 text-[15.5px] tracking-[-.04em] outline-none placeholder:text-[#526a8b] max-[480px]:text-[13px]" placeholder={placeholder} />
            </form>
            {!isExamPage && searchOpen && query && (
                <TeacherSearchResults query={query} close={() => { setSearchOpen(false); setSearch('') }} />
            )}
        </div>
        <div data-teacher-header-actions className="flex shrink-0 items-center gap-6 max-lg:gap-2 max-[480px]:gap-1.5">
            <button type="button" aria-label="Thông báo" popoverTarget="teacher-notifications" className={`relative ${iconButton}`}>
                <Bell className="size-[26px] max-[480px]:size-5" strokeWidth={1.8} aria-hidden="true" />
                {notices.length > 0 && <span className="absolute top-[5px] right-[1px] size-3 rounded-full border-2 border-white bg-[#fa515b]" aria-hidden="true" />}
            </button>
            <button type="button" popoverTarget="teacher-profile" aria-label={`Tài khoản ${teacherName}`} className="flex items-center gap-3.5">
                <span aria-hidden="true" className="grid size-[48px] place-items-center rounded-full bg-[linear-gradient(145deg,#e2eafb,#f2f5fc)] text-[20px] font-extrabold tracking-[-.08em] text-[#153568] max-[480px]:size-[37px] max-[480px]:text-base">{initials}</span>
                <strong className="hidden whitespace-nowrap text-[16px] font-extrabold tracking-[-.045em] sm:inline">GV. {teacherName}</strong>
                <ChevronDown size={13} className="hidden sm:block" aria-hidden="true" />
            </button>
            <div id="teacher-notifications" popover="auto" className={popoverClass}>
                <h2 className="font-bold">Thông báo</h2>
                {notices.map(([text, href]) => (
                    <a key={text} className="mt-2 block text-sm text-[#075dc6]" href={href}>{text}</a>
                ))}
                {notices.length ? <button type="button" onClick={clear} className="mt-3 text-sm">Đánh dấu đã đọc</button>
                    : <p className="mt-2 text-sm text-[#536b8d]">Chưa có cập nhật mới trong phiên này.</p>}
            </div>
            <div id="teacher-profile" popover="auto" className={popoverClass}>
                <h2 className="font-bold">GV. {teacherName}</h2>
                <p className="mt-1 text-sm text-[#536b8d]">Giáo viên</p>
                <button type="button" onClick={logout} className="mt-3 rounded-md px-2 py-1 text-sm font-semibold text-[#941a35] hover:bg-[#f9e2ec]">Đăng xuất</button>
            </div>
        </div>
    </header>
    )
}
