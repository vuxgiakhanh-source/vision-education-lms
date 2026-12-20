'use client'

import Link from 'next/link'
import Image from 'next/image'
import { usePathname } from 'next/navigation'
import { useEffect, useRef } from 'react'
import { House, FileText, ClipboardCheck, Calendar, Folder, Settings, X } from 'lucide-react'
import logo from '../../../assets/images/logo.webp'
import styles from './StudentLayout.module.css'

const navigation = [
  { label: 'Trang chủ', icon: House, href: '/student-dashboard' },
  { label: 'Phòng thi ảo', icon: FileText, href: '/student-exams' },
  { label: 'Tự luyện', icon: ClipboardCheck, href: '/student-practice' },
  { label: 'Lịch học', icon: Calendar, href: '/student-schedule' },
  { label: 'Kho tài liệu', icon: Folder, href: '/student-materials' },
  { label: 'Cài đặt', icon: Settings, href: '/student-settings' },
]

function SidebarNavigation({ activePath, onClose }: { activePath: string; onClose?: () => void }) {
  return (
    <>
      <div className={styles.brand}>
        <Image src={logo} alt="" />
        <div><strong>Vision</strong><span>Education</span></div>
        {onClose && (
          <button className={styles.drawerClose} type="button" onClick={onClose} aria-label="Đóng menu"><X size={20} aria-hidden="true" /></button>
        )}
      </div>
      <nav className={styles.navigation} aria-label="Menu học sinh">
        {navigation.map(({ label, href, icon: Icon }) => {
          const content = <><Icon aria-hidden="true" />{label}</>
          if (href?.includes('#')) {
            return (
              <a key={label} href={href} className={styles.navItem} onClick={event => {
                if (activePath === '/student-dashboard' && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
                  event.preventDefault()
                  window.location.hash = href.slice(href.indexOf('#'))
                }
                onClose?.()
              }}>{content}</a>
            )
          }
          const activeLocation = href && activePath.startsWith(`${href}/`)
          return href ? (
            <Link key={label} href={href} className={styles.navItem} aria-current={activePath === href ? 'page' : activeLocation ? 'location' : undefined} onClick={onClose}>{content}</Link>
          ) : (
            <button key={label} type="button" className={styles.navItem} disabled>
              {content}<small className="ms-auto">Chưa mở</small>
            </button>
          )
        })}
      </nav>
    </>
  )
}

export function StudentSidebar({ isOpen, onClose, dashboard }: { isOpen: boolean; onClose: () => void; dashboard: boolean }) {
  const pathname = usePathname()
  const drawer = useRef<HTMLDialogElement>(null)
  const activePath = dashboard ? '/student-dashboard' : pathname === '/schedule-preview' ? '/student-schedule' : pathname

  useEffect(() => {
    const dialog = drawer.current
    if (!dialog) return
    if (isOpen && !dialog.open) dialog.showModal()
    if (!isOpen && dialog.open) dialog.close()
  }, [isOpen])

  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 64rem)')
    function closeAtDesktop() {
      if (desktop.matches) drawer.current?.close()
    }
    desktop.addEventListener('change', closeAtDesktop)
    return () => desktop.removeEventListener('change', closeAtDesktop)
  }, [])

  return (
    <>
      <aside className={styles.sidebar}><SidebarNavigation activePath={activePath} /></aside>
      <dialog
        ref={drawer} id="student-menu" className={styles.drawer} aria-label="Menu học sinh" onClose={onClose}
        onClick={event => { if (event.target === event.currentTarget) onClose() }}
      >
        <SidebarNavigation activePath={activePath} onClose={onClose} />
      </dialog>
    </>
  )
}
