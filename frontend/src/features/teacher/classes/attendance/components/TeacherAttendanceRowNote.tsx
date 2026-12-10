import { Save } from 'lucide-react'
import { useState } from 'react'

export function TeacherAttendanceRowNote({ student, savedNote, disabled, onSave }: {
    student: string
    savedNote: string
    disabled: boolean
    onSave: (note: string) => Promise<void>
}) {
    const [draft, setDraft] = useState<string>()
    const [saveState, setSaveState] = useState<'saving' | 'saved' | 'failed'>()
    const note = draft ?? savedNote
    const changed = note !== savedNote
    const saving = saveState === 'saving'

    async function submitNote() {
        if (disabled || !changed || saving) return
        setSaveState('saving')
        try {
            await onSave(note)
            setDraft(undefined)
            setSaveState('saved')
        } catch {
            setSaveState('failed')
        }
    }

    return (
        <form className="attendance-row-note" onSubmit={event => { event.preventDefault(); void submitNote() }}>
            <input className="attendance-note" name="note" aria-label={`Ghi chú cho ${student}`} placeholder="Nhập ghi chú…"
                maxLength={16000} value={note} disabled={disabled} readOnly={saving}
                onChange={event => { setDraft(event.target.value); setSaveState(undefined) }} />
            <button className="class-button" type="submit" aria-label={`Lưu ghi chú cho ${student}`} title="Lưu ghi chú"
                data-hidden-action={(disabled || (!changed && !saving)) || undefined} disabled={disabled || !changed || saving}>
                <Save size={16} aria-hidden="true" />
            </button>
            {saving && <span className="sr-only" role="status">Đang lưu ghi chú…</span>}
            {saveState === 'saved' && <span className="sr-only" role="status">Đã lưu ghi chú</span>}
            {saveState === 'failed' && <span className="attendance-live-error" role="alert">Chưa lưu được. Hãy thử lại.</span>}
        </form>
    )
}
