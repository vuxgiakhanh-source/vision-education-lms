import { dangerButton, secondaryButton } from '../../../../../components/buttonClasses'
import { DialogHead } from '../../../../../components/DialogHead'
import room from '../../overview/pages/teacherExamOverviewClasses'
import Link from 'next/link'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Clock3, FileText, PencilLine, Trash2 } from 'lucide-react'

export type DraftCard = {
    href: string
    title: string | null
    pending: boolean
    key: string | null
    examId: number | null
    mayBeRemote: boolean
}

function draftName(card: DraftCard) {
    return card.title?.trim() || 'Kỳ thi chưa có tên'
}

export function TeacherExamDraftPanel({
    cards,
    status,
    onDiscard,
}: {
    cards: DraftCard[]
    status: 'loading' | 'failed' | 'ready'
    onDiscard: (card: DraftCard) => Promise<void>
}) {
    const dialog = useRef<HTMLDialogElement>(null)
    const cancelButton = useRef<HTMLButtonElement>(null)
    const heading = useRef<HTMLHeadingElement>(null)
    const submitting = useRef(false)
    const [selected, setSelected] = useState<DraftCard | null>(null)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const [message, setMessage] = useState('')

    useEffect(() => {
        if (!selected || !dialog.current || dialog.current.open) return
        dialog.current.showModal()
        cancelButton.current?.focus()
    }, [selected])

    async function discard(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (!selected || submitting.current) return
        submitting.current = true
        setBusy(true)
        setError('')
        try {
            await onDiscard(selected)
            setMessage(`Đã xóa bản nháp “${draftName(selected)}”.`)
            dialog.current?.close()
            requestAnimationFrame(() => heading.current?.focus())
        } catch {
            setError('Chưa xóa được bản nháp. Vui lòng thử lại.')
        } finally {
            submitting.current = false
            setBusy(false)
        }
    }

    return (
        <aside className={room.draftPanel} aria-labelledby="draft-list-title">
            <header className={room.draftHeading}>
                <span className={room.draftIcon}><Clock3 size={20} aria-hidden="true" /></span>
                <h2 id="draft-list-title" ref={heading} tabIndex={-1}>Kỳ thi nháp</h2>
                {cards.length > 0 && <span className={room.draftCount} aria-label={`${cards.length} kỳ thi nháp`}>{cards.length}</span>}
            </header>
            {status === 'loading' && <p className={room.draftMessage} role="status">Đang tải bản nháp…</p>}
            {status === 'failed' && <p className={room.draftMessage} role="status">Chưa tải được bản nháp từ hệ thống.</p>}
            {status === 'ready' && cards.length === 0 && (
                <p className={[room.draftMessage, room.draftEmpty].join(' ')}>Chưa có kỳ thi nháp.</p>
            )}
            {cards.length > 0 && (
                <ul className={room.draftList} aria-labelledby="draft-list-title" tabIndex={cards.length > 4 ? 0 : undefined}>
                    {cards.map(card => (
                        <li key={card.href} className={room.draftRow}>
                            <Link className={room.draftLink} href={card.href}>
                                <span className={room.draftFile}><FileText size={20} aria-hidden="true" /></span>
                                <span className={room.draftCopy}>
                                    <strong>{draftName(card)}</strong>
                                    {card.pending && <small>
                                        <PencilLine size={13} aria-hidden="true" />
                                        Chưa đồng bộ
                                    </small>}
                                </span>
                            </Link>
                            <button type="button" className={room.draftTrash} aria-label={`Xóa bản nháp: ${draftName(card)}`}
                                onClick={() => {
                                    setSelected(card)
                                    setError('')
                                    setMessage('')
                                }}>
                                <Trash2 size={18} aria-hidden="true" />
                            </button>
                        </li>
                    ))}
                </ul>
            )}
            {message && <p className={room.draftMessage} role="status">{message}</p>}
            <dialog ref={dialog} className={[room.dialog, room.draftDelete].join(' ')} aria-labelledby="room-draft-delete-title"
                onClose={() => setSelected(null)} onCancel={event => { if (submitting.current) event.preventDefault() }}>
                {selected && <form onSubmit={event => void discard(event)}>
                    <DialogHead icon={Trash2} title="Xóa bản nháp?" id="room-draft-delete-title" flush busy={busy} />
                    <p>Bản nháp “{draftName(selected)}” sẽ bị xóa khỏi danh sách.</p>
                    {error && <p role="alert" className={room.draftDeleteError}>{error}</p>}
                    <div className={room.draftDeleteActions}>
                        <button ref={cancelButton} type="button" className={secondaryButton} disabled={busy}
                            onClick={() => dialog.current?.close()}>Giữ bản nháp</button>
                        <button type="submit" className={dangerButton} disabled={busy}>
                            {busy ? 'Đang xóa…' : 'Xóa bản nháp'}
                        </button>
                    </div>
                </form>}
            </dialog>
        </aside>
    )
}
