import type { ReactNode } from 'react'
import styles from './StudentPageBanner.module.css'

export function StudentPageBanner({ title, icon, children, className, compact }: {
  title: string
  icon: ReactNode
  children?: ReactNode
  className?: string
  compact?: boolean
}) {
  return (
    <header className={[styles.banner, compact && styles.compact, className].filter(Boolean).join(' ')}>
      <div className={styles.icon} aria-hidden="true">{icon}</div>
      <div className={styles.copy}>
        <h1>{title}</h1>
        {children}
      </div>
    </header>
  )
}
