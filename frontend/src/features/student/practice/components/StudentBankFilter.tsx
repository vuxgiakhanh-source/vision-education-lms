import { useEffect, useRef } from 'react'
import { ChevronDown } from 'lucide-react'
import styles from '../studentPracticeClasses'

export function StudentBankFilter({ label, selected, choices, change }: {
  label: string
  selected: string[]
  choices: Record<string, string>
  change: (values: string[]) => void
}) {
  const picker = useRef<HTMLDetailsElement>(null)
  const summary = selected.length ? selected.map(key => choices[key]).join(', ') : label

  useEffect(() => {
    function closeOutside(event: PointerEvent) {
      const element = picker.current
      if (element?.open && event.target instanceof Node && !element.contains(event.target)) element.open = false
    }
    document.addEventListener('pointerdown', closeOutside)
    return () => document.removeEventListener('pointerdown', closeOutside)
  }, [])

  return <details ref={picker} className={styles.chapterPicker}
    onBlur={event => {
      if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false
    }}
    onKeyDown={event => {
      if (event.key === 'Escape') {
        event.currentTarget.open = false
        event.currentTarget.querySelector('summary')?.focus()
      }
    }}>
    <summary title={summary}><span>{summary}</span><ChevronDown size={16} aria-hidden="true" /></summary>
    <div className={styles.chapterOptions}>
      <label className={styles.chapterOption}>
        <input type="checkbox" checked={!selected.length} onChange={() => change([])} />{label}
      </label>
      {Object.entries(choices).map(([value, name]) => <label className={styles.chapterOption} key={value}>
        <input type="checkbox" checked={selected.includes(value)} onChange={event =>
          change(event.target.checked ? [...selected, value] : selected.filter(item => item !== value))
        } />{name}
      </label>)}
    </div>
  </details>
}
