import { primaryButton, secondaryButton } from '../../components/buttonClasses'
import { DialogHead } from '../../components/DialogHead'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { isAxiosError } from 'axios'
import { ClipboardList } from 'lucide-react'
import { authenticatedApi } from '../auth/session/authenticatedApi'
import s from './scoreFormClasses'

export type Scores = (number | null)[]
export type Sheet = { items: { id: number; title: string }[]; closed: boolean }

export function errorText(error: unknown) {
    const detail = isAxiosError(error) && error.response?.data?.detail
    return typeof detail === 'string' ? detail : 'Chưa thể cập nhật phiếu. Kiểm tra kết nối và thử lại.'
}

export function SheetDialog({ title, children, cancel, busy }: {
    title: string; children: ReactNode; cancel: () => void; busy: boolean
}) {
    const ref = useRef<HTMLDialogElement>(null)
    useEffect(() => {
        const node = ref.current!
        node.showModal()
        return () => node.close()
    }, [])
    return <dialog className={s.dialog} ref={ref} aria-label={title}
        onCancel={event => { event.preventDefault(); if (!busy) cancel() }}>
        <DialogHead icon={ClipboardList} title={title} flush busy={busy} onClose={cancel} />
        {children}
    </dialog>
}

export function ScoreEntry({ sheet, previous, url, teacher, done, cancel, disabledReason, onSavingChange, onEdit }: {
    sheet: Sheet; previous: Scores; url: string; teacher?: boolean; done: () => void; cancel: () => void
    disabledReason?: string; onSavingChange?: (saving: boolean) => void; onEdit?: (dirty: boolean) => void
}) {
    const [values, setValues] = useState(previous.map(n => n?.toString() ?? ''))
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const locked = Boolean(disabledReason) || (!teacher && sheet.closed)
    return <form className={s.fields} onSubmit={async event => {
        event.preventDefault()
        if (locked || busy) return
        setBusy(true)
        onSavingChange?.(true)
        try {
            await authenticatedApi.put(url, { items: sheet.items.map(item => item.id), previous,
                scores: values.map(value => value === '' ? null : Number(value)) })
            done()
        } catch (e) { setError(errorText(e)) }
        finally { setBusy(false); onSavingChange?.(false) }
    }}>
        <p role="status">{disabledReason || (locked ? 'Đã chốt · Thang điểm 10' : sheet.closed ? 'Sửa điểm đã chốt · Thang điểm 10' :
            'Thang điểm 10. Không làm bài nhập 0. Khi cô chốt, ô trống sẽ được tính 0.')}</p>
        {sheet.items.map((item, i) => <label key={item.id}>{item.title}
            <input type="number" inputMode="decimal" min="0" max="10" step="0.01" placeholder="—"
                readOnly={locked || busy} required={previous[i] != null} value={values[i]}
                onChange={e => {
                    const next = values.map((v, j) => j === i ? e.target.value : v)
                    setValues(next)
                    onEdit?.(next.some((value, index) => (value === '' ? null : Number(value)) !== previous[index]))
                }} />
        </label>)}
        {error && <p role="alert">{error}</p>}
        <div className={s.actions}>
            <button className={secondaryButton} type="button" onClick={cancel} disabled={busy}>{locked ? 'Đóng phiếu' : 'Hủy'}</button>
            {!locked && <button className={primaryButton} disabled={busy || !values.some(Boolean)}>
                {teacher ? 'Lưu điểm' : 'Gửi điểm'}</button>}
        </div>
    </form>
}
