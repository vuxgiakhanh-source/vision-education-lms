'use client'

import Link from 'next/link'
import { Bell, Menu, Search, X } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { searchText } from '../../../lib/text'
import { NotificationBadge, NotificationPopover } from '../NotificationPopover'
import type { useNotificationHistory } from '../NotificationHistory'
import { usePush } from '../PushToggle'
import { StudentProfileDropdown } from './StudentProfileDropdown'
import { StudentPushReminder } from './StudentPushReminder'
import { phoneHeaderBanner } from './studentPhoneTabClasses'
import type { StudentHeaderData, UserProfile } from './layoutTypes'

const topbar = [
  '[--page-pad:clamp(var(--student-unit),1.48vw,1.55*var(--student-unit))] [--ink:#091a38] [--muted:#536b8d] [--line:#e6edf7]',
  '[--shadow:0_12px_24px_#21457909,0_2px_5px_#21457904] flex items-center justify-between bg-[#f9fbfdaf] text-[color:var(--ink)] [&_button]:cursor-pointer',
  'min-h-[calc(3.875*var(--student-unit))] gap-[calc(.45*var(--student-unit))] px-[calc(.72*var(--student-unit))] py-[calc(.25*var(--student-unit))]',
  'lg:gap-[calc(.75*var(--student-unit))] lg:px-[calc(var(--page-pad)_+_.38*var(--student-unit))] wide:px-[var(--lms-wide-gutter)]',
  phoneHeaderBanner, 'max-sm:relative max-sm:z-10 max-sm:min-h-0 max-sm:gap-2 max-sm:px-[18px] max-sm:py-0 max-sm:text-white',
].join(' ')
const iconButton = [
  'relative place-items-center rounded-[50%] p-0 sm:hover:bg-[#e6eef9] size-[calc(2.65*var(--student-unit))]',
  'max-sm:size-[42px] max-sm:bg-[#0f2546b3] max-sm:[&>svg]:size-[21px]',
].join(' ')
const resultsPanel = [
  'absolute inset-x-0 top-[calc(100%_+_.5*var(--student-unit))] z-4 rounded-[calc(.9*var(--student-unit))] border border-[var(--line)] bg-white p-[calc(.55*var(--student-unit))] text-[#091a38] shadow-[0_10px_24px_#25436922]',
  '[&>*]:block [&>*]:rounded-[calc(.5*var(--student-unit))] [&>*]:px-[calc(.8*var(--student-unit))] [&>*]:py-[calc(.65*var(--student-unit))] [&>*]:text-[length:calc(.9*var(--student-unit))] [&>a:hover]:bg-[#eaf2fd]',
].join(' ')

/** Mã của hộp chuông, để nơi khác trên trang cũng mở được. */
export const studentNoticesId = 'student-notices'

export const studentNotices = {
  score_reminder: ['Cô nhắc em ôn lại bài sau 2 lần liên tiếp dưới 7 điểm.', '/student-practice'],
  attendance_reminder: ['Cô nhắc em đi học đều sau 2 buổi vắng liên tiếp.', '/student-schedule'],
  schedule: ['Trung tâm vừa cập nhật lịch học', '/student-schedule'],
  personal: ['Thông tin lớp hoặc buổi học của em có thay đổi', '/student-schedule'],
  attendance: ['Điểm danh của em đã cập nhật', '/student-schedule'],
  materials: ['Kho tài liệu của trung tâm có thay đổi', '/student-materials'],
  exams: ['Trung tâm vừa cập nhật kỳ thi hoặc bài tập', '/student-exams'],
  scores: ['Bài làm của em đã cập nhật', '/student-exams'],
  practice: ['Tự luyện của em có cập nhật', '/student-practice'],
} as const

export function StudentHeader({ history, data, user, dashboard, menuOpen, pageLabel, titleSlotRef, onOpenMobileMenu }: {
  history: ReturnType<typeof useNotificationHistory>
  data?: StudentHeaderData
  user: UserProfile
  dashboard: boolean
  menuOpen: boolean
  pageLabel?: string
  titleSlotRef: (slot: HTMLElement | null) => void
  onOpenMobileMenu: () => void
}) {
  const push = usePush(history)
  const resultsId = useId()
  const [query, setQuery] = useState('')
  const [showResults, setShowResults] = useState(false)
  // Điện thoại giấu ô tìm kiếm sau nút kính lúp.
  const [searchOpen, setSearchOpen] = useState(false)
  const searchInput = useRef<HTMLInputElement>(null)
  const normalized = searchText(query)
  const results = dashboard && data
    ? data.items.filter(item => searchText(item.title).includes(normalized)).slice(0, 6)
    : [
        { title: 'Phòng thi ảo', panel: '/student-exams' },
        { title: 'Tự luyện', panel: '/student-practice' },
        { title: 'Lịch học', panel: '/student-schedule' },
        { title: 'Kho tài liệu', panel: '/student-materials' },
        { title: 'Buổi học', panel: dashboard ? '#sessions' : '/student-dashboard#sessions' },
        { title: 'Thành viên', panel: dashboard ? '#members' : '/student-dashboard#members' },
      ].filter(item => searchText(item.title).includes(normalized))
  // Ô này chỉ biết tên các mục; tên tài liệu thì mở kho với sẵn từ khóa để tìm tiếp.
  const materialsHref = '/student-materials?q=' + encodeURIComponent(query.trim())
  const resultsOpen = showResults && Boolean(normalized)

  useEffect(() => {
    if (searchOpen) searchInput.current?.focus()
  }, [searchOpen])

  function closeSearch() {
    setShowResults(false)
    setSearchOpen(false)
  }

  return (
    <header className={topbar}>
      <div ref={titleSlotRef} data-title={pageLabel} className="min-w-0 flex-1 empty:before:text-[clamp(21px,6.1vw,25px)] empty:before:font-[750] empty:before:tracking-[-.02em] empty:before:content-[attr(data-title)] sm:hidden" />
      <button
        type="button" className={iconButton + ' hidden flex-none sm:grid lg:hidden'} aria-label="Mở menu"
        aria-expanded={menuOpen} aria-controls="student-menu" onClick={onOpenMobileMenu}
      ><Menu className="size-[calc(1.25*var(--student-unit))] stroke-[1.8]" aria-hidden="true" /></button>
      <div
        data-open={searchOpen || undefined}
        className="relative min-w-0 flex-1 max-sm:absolute max-sm:inset-x-3 max-sm:top-4 max-sm:z-2 max-sm:not-data-open:hidden lg:flex-[0_1_calc(39.2*var(--student-unit))]"
        onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setShowResults(false) }}
        onKeyDown={event => { if (event.key === 'Escape') closeSearch() }}
      >
        <form className="flex min-h-[calc(3*var(--student-unit))] items-center gap-[calc(.86*var(--student-unit))] rounded-[calc(2*var(--student-unit))] border border-[#e4ecf8]
          bg-[#fbfcfe] px-[calc(1.07*var(--student-unit))] leading-[1.5] text-[#314d72] shadow-[0_5px_12px_#274a7808] focus-within:border-[#8cb8ef]" role="search" onSubmit={event => { event.preventDefault(); setShowResults(true) }}>
          <Search className="size-[calc(1.43*var(--student-unit))] flex-none stroke-[1.8]" aria-hidden="true" />
          <input
            ref={searchInput}
            className="w-full min-w-0 border-0 bg-transparent px-0 py-[calc(.55*var(--student-unit))] text-[length:calc(.97*var(--student-unit))] leading-[1.5] tracking-[-.02em]
              text-[color:var(--ink)] outline-none! max-sm:[&::-webkit-search-cancel-button]:hidden placeholder:text-[#526a8b] placeholder:opacity-100"
            type="search" aria-label="Tìm kiếm trong lớp" aria-controls={resultsId}
            placeholder="Tìm kiếm…" autoComplete="off"
            value={query} onFocus={() => setShowResults(true)}
            onChange={event => { setQuery(event.target.value); setShowResults(true) }}
          />
          <button type="button" className="-me-2 grid size-9 flex-none place-items-center rounded-full sm:hidden" aria-label="Đóng tìm kiếm" onClick={closeSearch}><X size={20} aria-hidden="true" /></button>
        </form>
        <div className={resultsPanel} id={resultsId} hidden={!resultsOpen}>
          {results.map(item => dashboard && (data || item.panel.startsWith('#')) ? (
            <a key={item.title} href={data ? '#' + item.panel : item.panel} onClick={closeSearch}>{item.title}</a>
          ) : (
            <Link key={item.title} href={item.panel} onClick={closeSearch}>{item.title}</Link>
          ))}
          <Link href={materialsHref} onClick={closeSearch}>Tìm “{query.trim()}” trong Kho tài liệu</Link>
        </div>
      </div>
      <div className="flex items-center gap-[calc(.45*var(--student-unit))] max-lg:ms-auto lg:gap-[calc(1.65*var(--student-unit))]">
        <button type="button" className={iconButton + ' grid sm:hidden'} aria-label="Tìm kiếm" aria-expanded={searchOpen} onClick={() => setSearchOpen(true)}><Search strokeWidth={1.9} aria-hidden="true" /></button>
        <button type="button" aria-label={history.unread ? `Thông báo, ${history.unread} chưa đọc` : 'Thông báo'} popoverTarget={studentNoticesId} className={iconButton + ' inline-grid'}>
          <Bell className="size-[calc(1.62*var(--student-unit))] stroke-[1.8]" aria-hidden="true" />
          <NotificationBadge count={history.unread} className="-top-px sm:top-0 sm:left-1/2 sm:border-2 sm:border-white max-sm:-right-px" />
        </button>
        <NotificationPopover id={studentNoticesId} history={history} push={push} />
        <StudentProfileDropdown user={user} />
      </div>
      <StudentPushReminder push={push} />
    </header>
  )
}
