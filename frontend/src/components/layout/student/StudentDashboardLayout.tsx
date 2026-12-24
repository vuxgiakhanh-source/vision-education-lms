'use client'

import { usePathname } from 'next/navigation'
import { useState } from 'react'
import type { ReactNode } from 'react'
import { useAuthProfile } from '../../../features/auth/guards/AuthGuard'
import { getShortName } from '../../../lib/getShortName'
import { StudentHeader } from './StudentHeader'
import { StudentSidebar } from './StudentSidebar'
import type { StudentHeaderData, UserProfile } from './layoutTypes'

const layout = [
  '[--student-unit:1rem] [--student-pixel:1px] lg:[--student-unit:.9rem] lg:[--student-pixel:.9px]',
  '[--sidebar-width:calc(220*var(--student-pixel))] min-[101.25rem]:[--sidebar-width:calc(248*var(--student-pixel))]',
  '[--page-pad:clamp(var(--student-unit),1.48vw,1.55*var(--student-unit))] wide:[--page-pad:var(--lms-wide-gutter)]',
  'flex min-h-dvh min-w-0 bg-[#f2f5fb] leading-[normal] tracking-normal text-[#0a1c3c] [font-synthesis:none]',
  '[&_:focus-visible]:outline-2 [&_:focus-visible]:outline-offset-2 [&_:focus-visible]:outline-[#3972b7]',
  'has-[[data-student-exam-active]]:[&>aside]:hidden! has-[[data-student-exam-active]]:[&>dialog]:hidden!',
  'has-[[data-student-exam-active]]:[&>div>header]:hidden! has-[[data-student-exam-active]]:[&>div>main]:p-0!',
].join(' ')
const column = 'flex min-w-0 flex-1 flex-col'
const content = [
  column, 'px-[var(--page-pad)] pt-[calc(1.125*var(--student-unit))] pb-[calc(2.75*var(--student-unit))]',
  'lg:px-[calc(26*var(--student-pixel))] wide:px-[var(--lms-wide-gutter)] [&:has(>[data-student-exam-overview])]:px-[var(--page-pad)]',
  '[@media(max-width:480px)]:px-3! [@media(max-width:480px)]:pt-[.52rem] [@media(max-width:480px)]:pb-[1.6rem]',
].join(' ')

export function StudentDashboardLayout({
  headerData,
  user,
  children,
  dashboard,
}: {
  headerData?: StudentHeaderData
  user?: UserProfile
  children: ReactNode
  dashboard?: boolean
}) {
  const [menuOpen, setMenuOpen] = useState(false)
  const pathname = usePathname()
  const profile = useAuthProfile()
  const displayUser = user ?? { name: profile ? getShortName(profile.full_name) : 'Học sinh' }
  const isDashboard = dashboard ?? pathname === '/student-dashboard'

  return (
    <div className={layout}>
      <StudentSidebar isOpen={menuOpen} onClose={() => setMenuOpen(false)} dashboard={isDashboard} />
      <div className={column}>
        <StudentHeader data={headerData} user={displayUser} dashboard={isDashboard} menuOpen={menuOpen} onOpenMobileMenu={() => setMenuOpen(true)} />
        <main data-student-dashboard={isDashboard || undefined} className={isDashboard ? column : content}>
          {children}
        </main>
      </div>
    </div>
  )
}
