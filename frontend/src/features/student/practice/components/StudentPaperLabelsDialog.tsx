import { dialogFooter, primaryButton, secondaryButton } from '../../../../components/buttonClasses'
import { Tags } from 'lucide-react'
import { DialogHead } from '../../../../components/DialogHead'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { editPracticeLabels, getPracticeCategories, practiceError, type PracticeLabels } from '../services/studentPracticeService'

/** Lát 3.4: sửa Khối và Loại đề của đề em đã lưu. Dùng lại cách chọn của màn tải đề. */
export function StudentPaperLabelsDialog({ paperId, title, current, onClose, onSaved }: {
  paperId: number
  title: string
  current: PracticeLabels
  onClose: () => void
  onSaved: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [categories, setCategories] = useState<string[]>()
  const [labels, setLabels] = useState(current)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    dialog.current?.showModal()
    const controller = new AbortController()
    getPracticeCategories(controller.signal).then(setCategories, () => {
      if (!controller.signal.aborted) setError('Chưa tải được danh sách loại đề.')
    })
    return () => controller.abort()
  }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await editPracticeLabels(paperId, current, labels)
      onSaved()
    } catch (reason) {
      setError(practiceError(reason).detail.message || 'Chưa lưu được. Em hãy thử lại.')
    } finally {
      setBusy(false)
    }
  }

  return <dialog ref={dialog} aria-labelledby="paper-labels-title" onClose={onClose}
    onCancel={event => { if (busy) event.preventDefault() }}
    className="m-auto w-[min(28rem,94vw)] rounded-2xl border border-blue-100 bg-white p-6 text-[#142d52] shadow-xl backdrop:bg-slate-950/40">
    <form className="grid gap-4" onSubmit={submit}>
      <DialogHead icon={Tags} title="Sửa phân loại đề" id="paper-labels-title" note={title} flush busy={busy} onClose={onClose} />
      <label className="grid gap-1 text-sm">Khối
        <select value={labels.grade ?? ''} disabled={busy}
          onChange={event => setLabels(old => ({ ...old, grade: Number(event.target.value) || null }))}>
          <option value="">Chưa chọn khối</option>
          {[10, 11, 12].map(n => <option key={n} value={n}>Khối {n}</option>)}
        </select>
      </label>
      <label className="grid gap-1 text-sm">Loại đề
        <select value={labels.category ?? ''} disabled={busy || !categories}
          onChange={event => setLabels(old => ({ ...old, category: event.target.value || null }))}>
          <option value="">Chưa phân loại</option>
          {[...new Set([...(categories ?? []), ...(current.category ? [current.category] : [])])]
            .map(value => <option key={value}>{value}</option>)}
        </select>
      </label>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <div className={dialogFooter}>
        <button type="button" className={secondaryButton} disabled={busy} onClick={onClose}>Quay lại</button>
        <button className={primaryButton} disabled={busy}>{busy ? 'Đang lưu…' : 'Lưu'}</button>
      </div>
    </form>
  </dialog>
}
