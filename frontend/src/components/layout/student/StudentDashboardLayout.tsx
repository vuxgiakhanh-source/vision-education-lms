'use client'

import { usePathname } from 'next/navigation'
import { useState } from 'react'
import type { ReactNode } from 'react'
import { useAuthProfile } from '../../../features/auth/guards/AuthGuard'
import { getShortName } from '../../../lib/getShortName'
import { StudentHeader } from './StudentHeader'
import { StudentSidebar } from './StudentSidebar'
import type { StudentHeaderData, UserProfile } from './layoutTypes'
import styles from './StudentLayout.module.css'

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
    <div className={styles.layout}>
      <StudentSidebar isOpen={menuOpen} onClose={() => setMenuOpen(false)} dashboard={isDashboard} />
      <div className={styles.viewport}>
        <StudentHeader data={headerData} user={displayUser} dashboard={isDashboard} menuOpen={menuOpen} onOpenMobileMenu={() => setMenuOpen(true)} />
        <main className={isDashboard ? styles.dashboardContent : styles.scheduleContent}>
          {children}
        </main>
      </div>
    </div>
  )
}
