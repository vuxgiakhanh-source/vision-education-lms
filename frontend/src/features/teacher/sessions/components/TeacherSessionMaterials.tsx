import { RetryButton } from '../../../../components/RetryButton'
import { FileInput } from '../../../../components/FileInput'
import { useInputDialog } from '../../../../components/useInputDialog'
import { Folder, Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useLiveRevision } from '../../../../lib/useLiveRevision'
import { fileSize, kinds } from '../../materials/gradeFiles'
import { getGradeMaterials, gradeMaterialActions, materialFileTypes, materialInfo } from '../../materials/services/teacherMaterialService'
import type { GradeFilePreview } from '../../materials/types/gradeFilePreview'
import styles from './teacherSessionDialogClasses'

export function TeacherSessionMaterials({ grade, week, disabled }: { grade: number; week: number; disabled: boolean }) {
    const { ask, confirmAction, inputDialog } = useInputDialog()
    const live = useLiveRevision(true, 'materials')
    const [revision, setRevision] = useState(0)
    const [files, setFiles] = useState<GradeFilePreview[]>()
    const [adding, setAdding] = useState(false)
    const [failed, setFailed] = useState(false)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const refresh = () => setRevision(value => value + 1)
    const actions = gradeMaterialActions(grade, refresh)
    const scope = `Buổi ${week} của toàn khối ${grade}`
    useEffect(() => {
        const controller = new AbortController()
        getGradeMaterials(grade, controller.signal).then(rows => {
            if (controller.signal.aborted) return
            setFiles(rows.filter(row => row.folders.includes(`week:${week}`)))
            setFailed(false)
        }).catch(() => { if (!controller.signal.aborted) setFailed(true) })
        return () => controller.abort()
    }, [grade, week, live, revision])

    async function run(operation: () => Promise<string | void>) {
        if (busy || disabled) return
        setBusy(true)
        setError('')
        try {
            const reason = await operation()
            if (reason) setError(reason)
        } finally {
            setBusy(false)
        }
    }

    useEffect(() => {
        if (window.location.hash === '#tai-lieu-buoi-hoc') {
            const frame = requestAnimationFrame(() => document.getElementById('tai-lieu-buoi-hoc')?.scrollIntoView({ block: 'nearest' }))
            return () => cancelAnimationFrame(frame)
        }
    }, [])

    return <section id="tai-lieu-buoi-hoc" className={styles['dialog-section']}>
        {inputDialog}
        <div className={styles['dialog-section-head']}>
            <h3><Folder aria-hidden="true" />Tài liệu buổi học</h3>
            <button className={styles['dialog-button']} type="button" disabled={busy || disabled}
                onClick={() => setAdding(!adding)}>{adding ? 'Hủy' : <><Plus aria-hidden="true" />Thêm</>}</button>
        </div>
        <p className={styles['dialog-empty']}>Dùng chung cho {scope}.</p>
        {adding && <form className={styles.upload} onSubmit={event => {
            event.preventDefault()
            const data = new FormData(event.currentTarget)
            const file = data.get('file')
            if (!(file instanceof File) || !file.name) return
            void run(async () => {
                const reason = await actions.upload([file], { week: String(week), kind: String(data.get('kind')),
                    description: String(data.get('description')), topic: '', reference: false })
                if (!reason) setAdding(false)
                return reason
            })
        }}>
            <FileInput name="file" label="Chọn tệp" required accept={materialFileTypes} disabled={busy} hint="PDF, Word, PowerPoint, Excel hoặc ảnh PNG, JPG" />
            <select name="kind" aria-label="Loại tài liệu" disabled={busy}>
                {Object.entries(kinds).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
            <input name="description" aria-label="Mô tả" placeholder="Mô tả" maxLength={250} disabled={busy} />
            <button className={styles['dialog-button']} disabled={busy || disabled}>Tải lên</button>
        </form>}
        {error && <p role="alert">{error}</p>}
        {failed ? <p role="alert">Không tải được tài liệu. <RetryButton onClick={refresh} /></p>
            : !files ? <p role="status">Đang tải tài liệu…</p> : !files.length ? <p>Chưa có tài liệu.</p>
            : <ul className={styles['dialog-files']}>{files.map(file => <li key={file.id} className={styles['dialog-file']}>
                <strong><button type="button" disabled={busy || disabled} className="text-left font-semibold text-[#1a5095] wrap-anywhere hover:underline"
                    onClick={() => void run(() => actions.download(file))}>{file.name}</button>
                    {file.description && <small className="block">{file.description}</small>}</strong>
                <span>{fileSize(file.size)}</span>
                <button type="button" disabled={busy || disabled} onClick={async () => {
                    const text = await ask({ title: 'Sửa mô tả tài liệu', label: 'Dùng chung cho ' + scope,
                        initial: file.description, optional: true, maxLength: 250, submit: 'Lưu mô tả' })
                    if (text !== null && text.trim() !== file.description) void run(() => actions.save(file, { ...materialInfo(file, grade), description: text.trim() }))
                }}>Sửa</button>
                <button type="button" disabled={busy || disabled} onClick={async () => {
                    if (await confirmAction(`Xóa “${file.name}” khỏi kho khối ${grade} và mọi buổi dùng tệp này?`, 'Xóa tài liệu', true)) void run(() => actions.remove(file))
                }}>Xóa</button>
            </li>)}</ul>}
    </section>
}
