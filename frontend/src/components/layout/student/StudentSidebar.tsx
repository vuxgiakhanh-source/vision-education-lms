'use client'

import Link from 'next/link'
import Image from 'next/image'
import { usePathname } from 'next/navigation'
import { useEffect, useRef } from 'react'
import { House, FileText, ClipboardCheck, Calendar, Folder, X } from 'lucide-react'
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

const navigation = [
  { label: 'Trang chủ', icon: House, href: '/student-dashboard' },
  { label: 'Phòng thi ảo', icon: FileText, href: '/student-exams' },
  { label: 'Tự luyện', icon: ClipboardCheck, href: '/student-practice' },
  { label: 'Lịch học', icon: Calendar, href: '/student-schedule' },
  { label: 'Kho tài liệu', icon: Folder, href: '/student-materials' },
]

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
