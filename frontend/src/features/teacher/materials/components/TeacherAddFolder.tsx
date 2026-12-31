import { Plus } from 'lucide-react'
import { useState } from 'react'
import { secondaryButton } from '../../../../components/buttonClasses'
import type { useTeacherFolders } from './TeacherFolders'

/** Thêm chương, bài hoặc dạng ngay tại chỗ đang chọn, để cô không phải mở màn sửa cây thư mục. */
export function TeacherAddFolder({ label, start = false, folders, parent, kind, onAdded }: {
    label: string
    /** Hiện sẵn ô nhập khi chưa có mục nào để chọn. */
    start?: boolean
    folders: ReturnType<typeof useTeacherFolders>
    parent: string
    kind: 'folder' | 'type'
    onAdded?: (id: string) => void
}) {
    const [editing, setEditing] = useState(start)
    const [name, setName] = useState('')
    const [failed, setFailed] = useState(false)
    if (!editing) return <button type="button" onClick={() => setEditing(true)}
        className="flex min-h-10 w-fit cursor-pointer items-center gap-1.5 rounded-[.6rem] px-2 font-bold text-[#0a57d0] hover:bg-[#eef4fd] focus-visible:outline-2 focus-visible:outline-[#0a57d0]">
        <Plus size={16} aria-hidden="true" />{label}
    </button>
    async function submit() {
        const clean = name.trim()
        if (!clean || folders.busy) return
        setFailed(false)
        const id = await folders.add(parent, clean, kind)
        if (!id) {
            setFailed(true)
            return
        }
        setName('')
        setEditing(false)
        onAdded?.(id)
    }
    return <div className="grid w-full gap-1">
        <div className="flex gap-2">
            <input value={name} maxLength={80} aria-label={label} placeholder={`${label}…`} autoFocus={!start}
                className="min-h-10 min-w-0 flex-1 rounded-[.6rem] border border-[#cbdaf0] bg-white px-3 focus-visible:outline-2 focus-visible:outline-[#0a57d0]"
                onChange={event => setName(event.target.value)} onKeyDown={event => {
                    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
                    event.preventDefault()
                    void submit()
                }} />
            <button type="button" className={secondaryButton} disabled={!name.trim() || folders.busy} onClick={() => void submit()}>Thêm</button>
        </div>
        {failed && <p role="alert" className="text-sm text-[#a3201a]">{folders.error || 'Chưa thêm được. Cô bấm Thêm lại.'}</p>}
    </div>
}
