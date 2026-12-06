'use client'

import Link from 'next/link'
import { Bell, Menu, Search } from 'lucide-react'
import { useId, useState } from 'react'
import { classroomSearch, homework, weeklyHomeworkPanel } from '../../../features/student/dashboard/mock/studentClassroomMock'
import { searchText } from '../../../lib/text'
import { StudentProfileDropdown } from './StudentProfileDropdown'
import type { UserProfile } from './layoutTypes'
import styles from './StudentLayout.module.css'

const searchable = classroomSearch.map(item => ({ ...item, searchableTitle: searchText(item.title) }))

export function StudentHeader({ user, dashboard, menuOpen, onOpenMobileMenu }: {
  user: UserProfile
  dashboard: boolean
  menuOpen: boolean
  onOpenMobileMenu: () => void
}) {
  const noticesId = useId()
  const resultsId = useId()
  const [query, setQuery] = useState('')
  const [showResults, setShowResults] = useState(false)
  const normalized = searchText(query)
  const results = dashboard
    ? searchable.filter(item => item.searchableTitle.includes(normalized)).slice(0, 6)
    : [{ title: 'Lịch học', panel: 'schedule' }].filter(item => searchText(item.title).includes(normalized))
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
            placeholder="Tìm kiếm bài học, tài liệu, lớp học…" autoComplete="off"
            value={query} onFocus={() => setShowResults(true)}
            onChange={event => { setQuery(event.target.value); setShowResults(true) }}
          />
        </form>
        <div className={styles.searchResults} id={resultsId} hidden={!resultsOpen}>
          {results.length === 0 ? <p>Không tìm thấy kết quả.</p> : results.map(item => dashboard ? (
            <a key={item.title} href={'#' + item.panel} onClick={() => setShowResults(false)}>{item.title}</a>
          ) : (
            <Link key={item.title} href="/student-schedule" onClick={() => setShowResults(false)}>{item.title}</Link>
          ))}
        </div>
      </div>
      <div className={styles.headerActions}>
        <button type="button" aria-label="Thông báo" popoverTarget={noticesId} className={styles.iconButton + ' ' + styles.noticeTrigger}>
          <Bell className={styles.icon} aria-hidden="true" />
          {dashboard && <span className={styles.redDot} />}
        </button>
        <div id={noticesId} className={styles.headerPopover} popover="auto">
          <h2>Thông báo</h2>
          {dashboard ? (
            <>
              <p>Hạn nộp Bài tập Chương 1 vào 24/11.</p>
              <a href={'#' + weeklyHomeworkPanel(homework[0].week)} className="text-sm font-semibold text-[#075dc6]">Xem bài tập</a>
            </>
          ) : <p>Chưa có thông báo mới.</p>}
        </div>
        <StudentProfileDropdown user={user} />
      </div>
    </header>
  )
}
