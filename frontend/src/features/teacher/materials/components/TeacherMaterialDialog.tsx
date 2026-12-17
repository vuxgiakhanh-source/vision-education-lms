import { useState, type FormEvent, type RefObject } from 'react'
import { Download, X } from 'lucide-react'
import { fileSize, kinds } from '../gradeFiles'
import { materialFileTypes } from '../services/teacherMaterialService'
import { folderLabel, type LibraryItem } from './TeacherMaterialLibrary'
import s from '../TeacherMaterials.module.css'

const modes = {
    upload: 'Tải tài liệu lên',
    view: 'Thông tin tài liệu',
    edit: 'Sửa mô tả tài liệu',
}

export type MaterialMode = keyof typeof modes

type Props = {
    dialog: RefObject<HTMLDialogElement | null>
    mode: MaterialMode
    item?: LibraryItem
    /** Khối đang lọc, 0 là tất cả. */
    grade: number
    grades: number[]
    busy: boolean
    error: string
    onSubmit: (event: FormEvent<HTMLFormElement>) => void
    onDownload: (item: LibraryItem) => void
    onRemove: (item: LibraryItem) => void
}

export function TeacherMaterialDialog({ dialog, mode, item, grade, grades, busy, error, onSubmit, onDownload, onRemove }: Props) {
    const [confirmingRemoval, setConfirmingRemoval] = useState(false)
    return (
        <dialog className={s.dialog} ref={dialog} aria-labelledby="materials-dialog"
            onCancel={event => { if (busy) event.preventDefault() }}
            onClose={() => {
                setConfirmingRemoval(false)
                dialog.current?.querySelector('form')?.reset()
            }}>
            <form key={`${mode}:${item?.id}:${item?.description}:${grade}`} onSubmit={onSubmit}>
                <div className={s.bar}>
                    <h2 id="materials-dialog">{modes[mode]}</h2>
                    <button type="button" aria-label="Đóng" disabled={busy} onClick={() => dialog.current?.close()}><X /></button>
                </div>
                {mode === 'upload' ? (
                    <>
                        <label>Tệp tài liệu<input type="file" name="files" multiple required accept={materialFileTypes} /></label>
                        <label>Khối
                            <select name="grade" defaultValue={grade || ''} required>
                                <option disabled value="">Chọn khối</option>
                                {grades.map(id => <option key={id} value={id}>Khối {id}</option>)}
                            </select>
                        </label>
                        <label>Chủ đề<input name="topic" maxLength={100} placeholder="Ví dụ: Đạo hàm" /></label>
                        <label>Loại tài liệu
                            <select name="kind">
                                {Object.entries(kinds).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                            </select>
                        </label>
                    </>
                ) : item && <strong>{item.name}</strong>}
                {mode !== 'view' && <label>Mô tả<input name="description" maxLength={250} defaultValue={mode === 'edit' ? item?.description : ''} /></label>}
                {mode === 'view' && item && (
                    <>
                        <p>Khối {item.grade} · {kinds[item.kind]} · {fileSize(item.size)}</p>
                        <p>{item.description || 'Chưa có mô tả.'}</p>
                        {item.folders.length > 0 && <p>Phân loại: {item.folders.map(folderLabel).join(', ')}</p>}
                        <button type="button" className={s.primary} onClick={() => onDownload(item)}><Download size={17} />Tải xuống</button>
                    </>
                )}
                {mode === 'upload' && <small>Mọi lớp trong khối dùng chung, học sinh xem được ngay. Để trống chủ đề thì tài liệu vào mục Tham khảo. Mỗi tệp tối đa 50 MB.</small>}
                {confirmingRemoval && item && <p role="alert">Xóa tài liệu này khỏi kho Khối {item.grade}? Giáo viên và học sinh sẽ không còn thấy tệp. Không hoàn tác được.</p>}
                {error && <p role="alert" className={s.error}>{error}</p>}
                {mode !== 'view' && (
                    <div className={s.bar}>
                        {mode === 'edit' && item && <button type="button" className={s.remove} disabled={busy}
                            onClick={() => confirmingRemoval ? onRemove(item) : setConfirmingRemoval(true)}>
                            {confirmingRemoval ? 'Xác nhận xóa' : 'Xóa tài liệu'}
                        </button>}
                        <button className={s.primary} disabled={busy}>{busy ? 'Đang lưu…' : mode === 'upload' ? 'Tải lên' : 'Lưu mô tả'}</button>
                    </div>
                )}
            </form>
        </dialog>
    )
}
