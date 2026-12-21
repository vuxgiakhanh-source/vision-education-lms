import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { useLiveRevision } from '../../../../lib/useLiveRevision'
import { getRandomReview } from '../services/studentPracticeService'
import type { RandomReview } from '../types/studentPracticeTypes'
import { StudentPracticeQuestion } from './StudentPracticeQuestion'
import styles from '../StudentPractice.module.css'

export default function StudentRandomReview({ id, title, close }: { id: number; title: string; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [index, setIndex] = useState(0)
  const [rows, setRows] = useState<RandomReview[] | 'error'>()
  const live = useLiveRevision(true, 'exams', 'personal', 'class_catalog')
  useEffect(() => {
    dialog.current?.showModal()
    const controller = new AbortController()
    getRandomReview(id, controller.signal).then(data => {
      if (!controller.signal.aborted) setRows(data)
    }).catch(() => { if (!controller.signal.aborted) setRows('error') })
    return () => controller.abort()
  }, [id, live])
  const row = Array.isArray(rows) ? rows[index] : undefined
  return <dialog ref={dialog} className={styles.libraryDialog} style={{ width: 'min(54rem, 96vw)' }}
    onClose={close} aria-labelledby="random-review-title">
    <header className="mb-4 flex items-start justify-between gap-3">
      <h2 id="random-review-title" className="break-words text-lg font-extrabold">{title}</h2>
      <button aria-label="Đóng" className={styles.libraryPage} onClick={close}><X size={18} /></button>
    </header>
    {!rows ? <p role="status">Đang tải bài đã luyện…</p> : rows === 'error'
      ? <p role="alert">Chưa tải được bộ đề. Em hãy đóng và mở lại.</p>
      : <>
        <nav aria-label="Xem lại câu hỏi" className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <button disabled={!index} className={styles.libraryOutline} onClick={() => setIndex(index - 1)}>Câu trước</button>
          <strong aria-live="polite">Câu {index + 1}/{rows.length}</strong>
          <button disabled={index + 1 >= rows.length} className={styles.libraryOutline} onClick={() => setIndex(index + 1)}>Câu sau</button>
        </nav>
        {row?.item && row.result
          ? <StudentPracticeQuestion key={index} item={row.item} review={row.result} refresh={() => {}} close={close} />
          : <p role="status">Câu này không còn được mở cho em xem lại.</p>}
      </>}
  </dialog>
}
