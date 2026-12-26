'use client'

import { usePathname } from 'next/navigation'
import { useState } from 'react'
import type { ReactNode } from 'react'
import { useAuthProfile } from '../../../features/auth/guards/AuthGuard'
import { getShortName } from '../../../lib/getShortName'
import { useNotificationHistory } from '../NotificationHistory'
import { StudentNoticeProvider } from './StudentPhoneNotices'
import { StudentHeader, studentNotices } from './StudentHeader'
import { PhoneTitleSlot } from './StudentPhoneTitle'
import { StudentBottomNav, StudentSidebar, navigation } from './StudentSidebar'
import type { StudentHeaderData, UserProfile } from './layoutTypes'

const layout = [
  '[--student-unit:1rem] [--student-pixel:1px] lg:[--student-unit:.9rem] lg:[--student-pixel:.9px]',
  '[--sidebar-width:calc(220*var(--student-pixel))] min-[101.25rem]:[--sidebar-width:calc(248*var(--student-pixel))]',
  '[--page-pad:clamp(var(--student-unit),1.48vw,1.55*var(--student-unit))] wide:[--page-pad:var(--lms-wide-gutter)]',
  'flex min-h-dvh min-w-0 bg-[#f2f5fb] leading-[normal] tracking-normal text-[#0a1c3c] [font-synthesis:none]',
  '[&_:focus-visible]:outline-2 [&_:focus-visible]:outline-offset-2 [&_:focus-visible]:outline-[#3972b7]',
  'has-[[data-student-exam-active]]:[&>aside]:hidden! has-[[data-student-exam-active]]:[&>dialog]:hidden!',
  'has-[[data-student-exam-active]]:[&>nav]:hidden! has-[[data-student-exam-active]]:[&>div>header]:hidden! has-[[data-student-exam-active]]:[&>div>main]:p-0!',
].join(' ')
const column = 'flex min-w-0 flex-1 flex-col'
// Chừa chỗ cho thanh điều hướng dưới đáy trên điện thoại.
const phoneBottom = ' max-sm:pb-[calc(84px+env(safe-area-inset-bottom))]!'
const content = [
  column, 'px-[var(--page-pad)] pt-[calc(1.125*var(--student-unit))] pb-[calc(2.75*var(--student-unit))]',
  'lg:px-[calc(26*var(--student-pixel))] wide:px-[var(--lms-wide-gutter)] [&:has(>[data-student-exam-overview])]:px-[var(--page-pad)]',
  'max-sm:px-4! max-sm:pt-4!',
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
  const [titleSlot, setTitleSlot] = useState<HTMLElement | null>(null)
  const pathname = usePathname()
  const profile = useAuthProfile()
  const history = useNotificationHistory(profile?.id, studentNotices, true)
  const displayUser = user ?? { name: profile ? getShortName(profile.full_name) : 'Học sinh' }
  const isDashboard = dashboard ?? pathname === '/student-dashboard'

  return (
    <StudentNoticeProvider history={history}>
      <div className={layout}>
        <StudentSidebar isOpen={menuOpen} onClose={() => setMenuOpen(false)} dashboard={isDashboard} />
        <div className={column}>
          <StudentHeader history={history} data={headerData} user={displayUser} dashboard={isDashboard} menuOpen={menuOpen} pageLabel={navigation.find(item => pathname.startsWith(item.href))?.label} titleSlotRef={setTitleSlot} onOpenMobileMenu={() => setMenuOpen(true)} />
          <main data-student-dashboard={isDashboard || undefined} className={(isDashboard ? column : content) + phoneBottom}>
            <PhoneTitleSlot value={titleSlot}>{children}</PhoneTitleSlot>
          </main>
        </div>
        <StudentBottomNav dashboard={isDashboard} />
      </div>
    </StudentNoticeProvider>
  )
}
