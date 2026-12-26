'use client'

import Link from 'next/link'
import Image from 'next/image'
import { usePathname } from 'next/navigation'
import { useEffect, useRef } from 'react'
import { House, FileText, ClipboardCheck, Calendar, Folder, X } from 'lucide-react'
import { useStudentNotices } from './StudentPhoneNotices'
import logo from '../../../assets/images/logo.webp'

const brand = [
  'mb-[calc(28*var(--student-pixel))] flex items-center gap-[calc(12*var(--student-pixel))] p-[calc(8*var(--student-pixel))] pt-[calc(16*var(--student-pixel))] leading-[1.25] tracking-[-.025em]',
  '[&_img]:h-[calc(38*var(--student-pixel))] [&_img]:w-auto [&_img]:object-contain [&_img]:[filter:hue-rotate(-27deg)_saturate(.92)_brightness(.96)]',
  '[&_strong]:block [&_strong]:text-[length:calc(16*var(--student-pixel))] [&_strong]:font-bold [&_strong]:text-[#142c50]',
  '[&_span]:block [&_span]:text-[length:calc(13.5*var(--student-pixel))] [&_span]:font-semibold [&_span]:text-[#476684]',
].join(' ')
const navItem = [
  'flex items-center gap-[calc(12*var(--student-pixel))] rounded-[calc(12*var(--student-pixel))] px-[calc(14*var(--student-pixel))] py-[calc(10*var(--student-pixel))]',
  'text-start text-[length:calc(13.5*var(--student-pixel))] leading-[1.5] font-medium whitespace-nowrap text-[#304b6a]',
  'min-[101.25rem]:py-[calc(12*var(--student-pixel))] min-[101.25rem]:text-[length:calc(15*var(--student-pixel))]',
  '[&_svg]:size-[calc(19*var(--student-pixel))] [&_svg]:flex-none [&_svg]:text-[#4b6c92] [&_svg]:stroke-[1.8]',
  'disabled:cursor-not-allowed disabled:opacity-50 [&:not(:disabled):hover]:bg-[#e8f0fb]',
  'aria-[current]:bg-[#e0ecfc] aria-[current]:font-semibold aria-[current]:text-[#17477f] aria-[current]:shadow-[inset_calc(3*var(--student-pixel))_0_#3972b7]',
  'aria-[current]:[&_svg]:text-[#17477f] aria-[current]:[&_svg]:stroke-[2.2]',
].join(' ')

export const navigation = [
  { label: 'Trang chủ', icon: House, href: '/student-dashboard' },
  { label: 'Phòng thi ảo', shortLabel: 'Phòng thi', icon: FileText, href: '/student-exams' },
  { label: 'Tự luyện', icon: ClipboardCheck, href: '/student-practice' },
  { label: 'Lịch học', icon: Calendar, href: '/student-schedule' },
  { label: 'Kho tài liệu', shortLabel: 'Tài liệu', icon: Folder, href: '/student-materials' },
]

const bottomItem = [
  'flex min-h-[56px] flex-col items-center justify-center gap-[3px] text-[11.5px] leading-[1.2] font-semibold text-[#536b88]',
  '[&_span]:grid [&_span]:h-[30px] [&_span]:w-[54px] [&_span]:place-items-center [&_span]:rounded-full',
  'aria-[current]:font-bold aria-[current]:text-[#174f93] aria-[current]:[&_span]:bg-[#dbe9fc]',
].join(' ')

/** Thanh điều hướng của điện thoại, thay cho menu ba gạch. Bố cục trang tự ẩn thanh này khi đang làm bài. */
export function StudentBottomNav({ dashboard }: { dashboard: boolean }) {
  const pathname = usePathname()
  const notices = useStudentNotices()
  return (
    <nav className="fixed inset-x-0 bottom-0 z-10 grid grid-cols-5 border-t border-[#dde6f1] bg-white px-1.5 pt-1.5 pb-[calc(6px+env(safe-area-inset-bottom))] sm:hidden" aria-label="Menu học sinh">
      {navigation.map(({ label, shortLabel, href, icon: Icon }) => {
        const unread = notices.filter(item => item.path === href)
        const count = unread.length
        // Giữ tiêu đề Phòng thi trong khung nhìn khi mở từ thanh điều hướng.
        const destination = href === '/student-exams' ? href : unread[0]?.href ?? href
        const active = href === '/student-dashboard' ? dashboard : pathname === href ? 'page' : pathname.startsWith(`${href}/`) ? 'location' : undefined
        return (
          <Link key={href} href={destination} aria-label={count ? `${shortLabel ?? label}, ${count} tin mới` : undefined} className={bottomItem} aria-current={active === true ? 'page' : active || undefined}>
            <span className="relative">
              <Icon size={22} strokeWidth={active ? 2.2 : 1.8} aria-hidden="true" />
              {count > 0 && <b aria-hidden="true" className="absolute -top-0.5 left-[32px] min-w-[17px] rounded-full bg-[#dc2033] px-1 text-center text-[10.5px] leading-[17px] font-bold text-white ring-2 ring-white tabular-nums">{count > 99 ? '99+' : count}</b>}
            </span>{shortLabel ?? label}
          </Link>
        )
      })}
    </nav>
  )
}

function SidebarNavigation({ activePath, onClose }: { activePath: string; onClose?: () => void }) {
  return (
    <>
      <div className={brand}>
        <Image src={logo} alt="" />
        <div><strong>Vision</strong><span>Education</span></div>
        {onClose && (
          <button className="ms-auto grid size-[36px] place-items-center rounded-[8px] hover:bg-[#e8f0fb]" type="button" onClick={onClose} aria-label="Đóng menu"><X size={20} aria-hidden="true" /></button>
        )}
      </div>
      <nav className="grid gap-[calc(6*var(--student-pixel))] px-[calc(2*var(--student-pixel))]" aria-label="Menu học sinh">
        {navigation.map(({ label, href, icon: Icon }) => {
          const content = <><Icon aria-hidden="true" />{label}</>
          if (href?.includes('#')) {
            return (
              <a key={label} href={href} className={navItem} onClick={event => {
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
            <Link key={label} href={href} className={navItem} aria-current={activePath === href ? 'page' : activeLocation ? 'location' : undefined} onClick={onClose}>{content}</Link>
          ) : (
            <button key={label} type="button" className={navItem} disabled>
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
  const activePath = dashboard ? '/student-dashboard' : pathname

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
      <aside className="sticky top-0 hidden h-dvh w-[var(--sidebar-width)] flex-none flex-col overflow-y-auto border-e border-[#dce7f4] bg-[#f1f6fd] p-[calc(14*var(--student-pixel))] lg:flex
        min-[101.25rem]:px-[calc(18*var(--student-pixel))] min-[101.25rem]:py-[calc(20*var(--student-pixel))]"><SidebarNavigation activePath={activePath} /></aside>
      <dialog
        ref={drawer} id="student-menu" className="fixed inset-y-0 right-auto left-0 m-0 h-dvh max-h-none w-[min(256px,82vw)] max-w-none border-0 bg-[#f1f6fd] p-[14px] text-[#142c50] shadow-[0_12px_24px_#21457929] backdrop:bg-[#12284d75] lg:hidden" aria-label="Menu học sinh" onClose={onClose}
        onClick={event => { if (event.target === event.currentTarget) onClose() }}
      >
        <SidebarNavigation activePath={activePath} onClose={onClose} />
      </dialog>
    </>
  )
}
