'use client'

import Link from 'next/link'
import { Bell, Menu, Search } from 'lucide-react'
import { useId, useState } from 'react'
import { searchText } from '../../../lib/text'
import { useLiveNotices } from '../../../lib/useLiveRevision'
import { useAuthProfile } from '../../../features/auth/guards/AuthGuard'
import { StudentProfileDropdown } from './StudentProfileDropdown'
import type { StudentHeaderData, UserProfile } from './layoutTypes'
import styles from './StudentLayout.module.css'

const studentNotices = {
  schedule: ['Trung tâm vừa cập nhật lịch học', '/student-schedule'],
  personal: ['Thông tin lớp hoặc buổi học của em có thay đổi', '/student-schedule'],
  attendance: ['Điểm danh của em đã cập nhật', '/student-schedule'],
  materials: ['Kho tài liệu của trung tâm có thay đổi', '/student-materials'],
  exams: ['Trung tâm vừa cập nhật kỳ thi hoặc bài tập', '/student-exams'],
  scores: ['Bài làm của em đã cập nhật', '/student-exams'],
  practice: ['Tự luyện của em có cập nhật', '/student-practice'],
} as const

export function StudentHeader({ data, user, dashboard, menuOpen, onOpenMobileMenu }: {
  data?: StudentHeaderData
  user: UserProfile
  dashboard: boolean
  menuOpen: boolean
  onOpenMobileMenu: () => void
}) {
  const noticesId = useId()
  const profile = useAuthProfile()
  const { notices, clear } = useLiveNotices(Boolean(profile), studentNotices)
  const resultsId = useId()
  const [query, setQuery] = useState('')
  const [showResults, setShowResults] = useState(false)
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
  const resultsOpen = showResults && Boolean(normalized)

  return (
    <header className={styles.topbar}>
      <button
        type="button" className={styles.iconButton + ' ' + styles.mobileMenu} aria-label="Mở menu"
        aria-expanded={menuOpen} aria-controls="student-menu" onClick={onOpenMobileMenu}
      ><Menu className={styles.icon} aria-hidden="true" /></button>
      <div
        className={styles.searchWrap}
        onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setShowResults(false) }}
        onKeyDown={event => { if (event.key === 'Escape') setShowResults(false) }}
      >
        <form className={styles.search} role="search" onSubmit={event => { event.preventDefault(); setShowResults(true) }}>
          <Search className={styles.icon} aria-hidden="true" />
          <input
            type="search" aria-label="Tìm kiếm trong lớp" aria-controls={resultsId}
            placeholder="Tìm kiếm…" autoComplete="off"
            value={query} onFocus={() => setShowResults(true)}
            onChange={event => { setQuery(event.target.value); setShowResults(true) }}
          />
        </form>
        <div className={styles.searchResults} id={resultsId} hidden={!resultsOpen}>
          {results.length === 0 ? <p>Không tìm thấy kết quả.</p> : results.map(item => dashboard && (data || item.panel.startsWith('#')) ? (
            <a key={item.title} href={data ? '#' + item.panel : item.panel} onClick={() => setShowResults(false)}>{item.title}</a>
          ) : (
            <Link key={item.title} href={item.panel} onClick={() => setShowResults(false)}>{item.title}</Link>
          ))}
        </div>
      </div>
      <div className={styles.headerActions}>
        <button type="button" aria-label="Thông báo" popoverTarget={noticesId} className={styles.iconButton + ' ' + styles.noticeTrigger}>
          <Bell className={styles.icon} aria-hidden="true" />
          {(notices.length > 0 || (dashboard && data?.notice)) && <span className={styles.redDot} />}
        </button>
        <div id={noticesId} className={styles.headerPopover} popover="auto">
          <h2>Thông báo</h2>
          {notices.map(([text, href]) => (
            <a key={text} className="mt-2 block text-sm font-semibold text-[#075dc6]" href={href}>{text}</a>
          ))}
          {notices.length > 0 && <button type="button" className="mt-3 text-sm" onClick={clear}>Đánh dấu đã đọc</button>}
          {dashboard && data?.notice ? (
            <>
              <p>{data.notice.text}</p>
              <a href={'#' + data.notice.panel} className="text-sm font-semibold text-[#075dc6]">Xem bài tập</a>
            </>
          ) : !notices.length && <p>Chưa có cập nhật mới trong phiên này.</p>}
        </div>
        <StudentProfileDropdown user={user} />
      </div>
    </header>
  )
}
