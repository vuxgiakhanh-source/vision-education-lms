import type { ReactNode } from 'react'
import styles from './StudentPageBanner.module.css'

export function StudentPageBanner({ title, icon, children, className }: {
  title: string
  icon: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <header className={className ? `${styles.banner} ${className}` : styles.banner}>
      <div className={styles.icon} aria-hidden="true">{icon}</div>
      <div className={styles.copy}>
        <h1>{title}</h1>
        {children}
      </div>
    </header>
  )
}
