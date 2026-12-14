import type { FormEvent, RefObject } from 'react'
import { Download, X } from 'lucide-react'
import { useTeacherClassPreview } from '../../classes/components/TeacherClassPreviewProvider'
import { download, fileSize, kinds } from '../gradeFiles'
import type { GradeFilePreview } from '../types/gradeFilePreview'
import s from '../TeacherMaterials.module.css'

const modes = {
    upload: 'Tải tài liệu lên',
    share: 'Chia sẻ tài liệu',
    view: 'Thông tin tài liệu',
    edit: 'Chỉnh sửa tài liệu',
}

export type MaterialMode = keyof typeof modes

type Props = {
    dialog: RefObject<HTMLDialogElement | null>
    mode: MaterialMode
    item?: GradeFilePreview & { grade: number }
    grade: number
    folders: { id: number; label: string }[]
    submit: (event: FormEvent<HTMLFormElement>) => void
}

export function TeacherMaterialDialog({ dialog, mode, item, grade, folders, submit }: Props) {
    const { classes } = useTeacherClassPreview()
    const scope = folders.find((f) => f.id === grade)
    const visibleClasses = classes.filter((c) => !item?.grade || c.grade === item.grade)
    return (
        <dialog
            className={s.dialog}
            ref={dialog}
            aria-labelledby="materials-dialog"
            onClose={() => dialog.current?.querySelector('form')?.reset()}
        >
            <form key={mode + item?.id + grade} onSubmit={submit}>
                <div className={s.bar}>
                    <h2 id="materials-dialog">{modes[mode]}</h2>
                    <button type="button" aria-label="Đóng" onClick={() => dialog.current?.close()}>
                        <X />
                    </button>
                </div>
                {item && mode !== 'edit' && <strong>{item.name}</strong>}
                {mode === 'upload' && (
                    <>
                        <label>
                            Tệp tài liệu
                            <input type="file" name="files" multiple required />
                        </label>
                        <label>
                            Thư mục
                            <select name="grade" defaultValue={scope?.id ?? ''} required>
                                <option disabled value="">
                                    Chọn thư mục
                                </option>
                                {folders.map((f) => (
                                    <option key={f.id} value={f.id}>
                                        {f.label}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <label>
                            Chủ đề
                            <input name="topic" placeholder="Ví dụ: Đạo hàm" />
                        </label>
                    </>
                )}
                {mode === 'edit' && (
                    <label>
                        Tên tài liệu
                        <input name="name" required pattern=".*\S.*" defaultValue={item?.name} />
                    </label>
                )}
                {(mode === 'upload' || mode === 'edit') && (
                    <>
                        <label>
                            Loại tài liệu
                            <select name="kind" defaultValue={item?.kind}>
                                {Object.entries(kinds).map(([k, v]) => (
                                    <option key={k} value={k}>
                                        {v}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <label>
                            Mô tả
                            <input name="description" defaultValue={item?.description} />
                        </label>
                    </>
                )}
                {mode === 'share' && (
                    <fieldset>
                        <legend>Lớp được xem</legend>
                        {visibleClasses.map((c) => (
                            <label key={c.id}>
                                <input
                                    type="checkbox"
                                    name="class"
                                    value={c.id}
                                    defaultChecked={item?.sharedClassIds?.includes(c.id)}
                                />
                                {c.title}
                            </label>
                        ))}
                        {!visibleClasses.length && 'Chưa có lớp trong khối.'}
                    </fieldset>
                )}
                {mode === 'view' && item && (
                    <>
                        <p>
                            {folders.find((f) => f.id === item.grade)?.label} · {kinds[item.kind]} ·{' '}
                            {fileSize(item.size)}
                        </p>
                        <p>{item.description}</p>
                        {item.folders
                            .filter((f) => f.startsWith('topic:'))
                            .map((f) => (
                                <p key={f}>Chủ đề: {f.slice(6)}</p>
                            ))}
                        <button type="button" className={s.primary} onClick={() => download(item)}>
                            <Download size={17} />
                            {item.file ? 'Tải xuống' : 'Tải mô tả mẫu'}
                        </button>
                    </>
                )}
                {mode !== 'view' && (
                    <>
                        <small>
                            Bản xem thử chỉ lưu đến khi tải lại trang. Học sinh chưa nhận được tài liệu.
                        </small>
                        <button className={s.primary}>
                            {mode === 'upload' ? 'Tải lên' : 'Lưu thay đổi'}
                        </button>
                    </>
                )}
            </form>
        </dialog>
    )
}
