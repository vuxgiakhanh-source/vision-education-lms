import { Search } from 'lucide-react'
import styles from './LearningLibrary.module.css'

export function LearningLibrarySearch({ label, placeholder, value, onChange, className }: {
  label: string
  placeholder: string
  value: string
  onChange: (value: string) => void
  className?: string
}) {
  return (
    <label className={[styles.search, className].filter(Boolean).join(' ')}>
      <Search size={18} aria-hidden="true" />
      <input type="search" aria-label={label} placeholder={placeholder} value={value} onChange={event => onChange(event.target.value)} />
    </label>
  )
}
