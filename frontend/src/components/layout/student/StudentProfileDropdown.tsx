'use client'

import { useId } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ChevronDown } from 'lucide-react'
import type { UserProfile } from './layoutTypes'
import { signOut } from '../../../features/auth/session/accessToken'
import styles from './StudentLayout.module.css'

export function StudentProfileDropdown({ user }: { user: UserProfile }) {
  const id = useId()
  const router = useRouter()
  const initials = user.name.trim().split(/\s+/).slice(-2).map(word => word.charAt(0)).join('').toLocaleUpperCase('vi')

  async function logout() {
    await signOut()
    router.push('/login')
  }

  return (
    <>
      <button className={styles.profile} type="button" aria-label={'Tài khoản ' + user.name} popoverTarget={id}>
        <span className={styles.avatar} aria-hidden="true">
          {user.avatarUrl ? <img src={user.avatarUrl} alt="" /> : initials}
        </span>
        <strong>{user.name}</strong>
        <ChevronDown className={styles.icon} aria-hidden="true" />
      </button>
      <div id={id} className={styles.headerPopover} popover="auto">
        <h2>{user.name}</h2>
        <p>Học sinh</p>
        <Link href="/change-password" className={`${styles.profileAction} ${styles.profileLink}`}>Đổi mật khẩu</Link>
        <button type="button" className={styles.profileAction} onClick={logout}>Đăng xuất</button>
      </div>
    </>
  )
}
