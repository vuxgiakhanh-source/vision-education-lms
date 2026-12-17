import { TeacherFileFolders } from './TeacherFileFolders'
import { TeacherFileBadge } from '../../../materials/components/TeacherFileBadge'
import './TeacherClassFiles.css'
import { ArrowDown, ArrowUp, Download, Ellipsis, Eye, FileText, FolderOpen, Pencil, Plus, Search, Upload, X } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { searchText } from '../../../../../lib/text'
import { kinds, download, fileSize, updatedDate, updatedTime } from '../../../materials/gradeFiles'
import { useTeacherClassPreview } from '../../components/TeacherClassPreviewProvider'
import { useTeacherMaterialPreview } from '../../../materials/components/TeacherMaterialPreviewProvider'
import { classSessionRecords } from '../../sessions/mock/teacherClassSessions.mock'
import { materialFileTypes, type MaterialFields } from '../../../materials/services/teacherMaterialService'
import type { GradeFilePreview } from '../../../materials/types/gradeFilePreview'

export type LessonTopic = { teachingWeek?: number; topic: string }

/** Kho thật. Mỗi thao tác trả về câu báo lỗi, hoặc undefined khi thành công. Không truyền thì dùng dữ liệu mẫu. */
export type FileSource = {
    files: GradeFilePreview[]
    lessons: LessonTopic[]
    upload: (files: File[], fields: MaterialFields) => Promise<string | undefined>
    save: (doc: GradeFilePreview, description: string) => Promise<string | undefined>
    remove: (doc: GradeFilePreview) => Promise<string | undefined>
    download: (doc: GradeFilePreview) => Promise<string | undefined>
}

export function TeacherClassFiles({ grade, active, source }: { grade: number; active: boolean; source?: FileSource }) {
    const { classes } = useTeacherClassPreview()
    const { gradeFiles, updateGradeFiles } = useTeacherMaterialPreview()
    const files = source?.files ?? gradeFiles[grade] ?? []
    const [folder, setFolder] = useState(!source && grade === 12 ? 'week:17' : 'all')
    const [query, setQuery] = useState('')
    const [newestFirst, setNewestFirst] = useState(true)
    const [checked, setChecked] = useState<string[]>([])
    const [preview, setPreview] = useState<GradeFilePreview>()
    const [edit, setEdit] = useState<GradeFilePreview>()
    const [notice, setNotice] = useState('')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const [confirmingRemoval, setConfirmingRemoval] = useState(false)
    const add = useRef<HTMLDialogElement>(null)
    const detail = useRef<HTMLDialogElement>(null)
    const editDialog = useRef<HTMLDialogElement>(null)
    const selectAll = useRef<HTMLInputElement>(null)
    const gradeClasses = classes.filter(entry => entry.grade === grade)
    const sessions: LessonTopic[] = source?.lessons ?? gradeClasses.flatMap(entry => entry.schedule ?? classSessionRecords.filter(session => session.owner === entry.id))
    const fileFolders = files.flatMap(doc => doc.folders)
    const weeks = [...new Set([
        ...sessions.flatMap(session => session.teachingWeek === undefined ? [] : [session.teachingWeek]),
        ...fileFolders.filter(id => id.startsWith('week:')).map(id => Number(id.slice(5))),
    ])].sort((first, second) => first - second)
    const defaultTopics = source ? [] : grade === 12 ? ['Đạo hàm', 'Ứng dụng đạo hàm', 'Khác'] : ['Khác']
    const topics = [...new Set([...defaultTopics, ...fileFolders.filter(id => id.startsWith('topic:')).map(id => id.slice(6))])]
    const inFolder = files.filter(doc => folder === 'all' || doc.folders.includes(folder))
    const latest = inFolder.length ? Math.max(...inFolder.map(doc => doc.updatedAt.getTime())) : undefined
    const visible = inFolder.filter(doc => searchText(`${doc.name} ${doc.description}`).includes(searchText(query)))
        .sort((a, b) => (newestFirst ? 1 : -1) * (b.updatedAt.getTime() - a.updatedAt.getTime()))
    const allChecked = visible.length > 0 && visible.every(doc => checked.includes(doc.id))

    useEffect(() => {
        if (selectAll.current) selectAll.current.indeterminate = checked.length > 0 && !allChecked
    }, [checked.length, allChecked])
    useEffect(() => {
        if (preview) detail.current?.showModal()
    }, [preview])
    useEffect(() => {
        if (edit) editDialog.current?.showModal()
    }, [edit])
    function folderName(id: string, full = false) {
        if (id === 'all') return 'Tất cả tài liệu'
        if (id === 'reference') return 'Tham khảo'
        if (id.startsWith('topic:')) return id.slice(6)
        const week = id.slice(5)
        const matching = new Set(sessions.filter(session => session.teachingWeek === Number(week) && session.topic !== 'Chưa cập nhật nội dung').map(session => session.topic))
        const topic = !source && grade === 12 && week === '17' ? 'Đạo hàm và ứng dụng' : matching.size === 1 ? [...matching][0] : undefined
        return `Buổi ${week}${full && topic ? ` – ${topic}` : ''}`
    }

    /** Chạy một thao tác của kho thật: khóa nút khi đang gửi, hiện lỗi ngay trong hộp. */
    async function run(action: Promise<string | undefined>, done: () => void) {
        setBusy(true)
        setError('')
        const failure = await action
        setBusy(false)
        if (failure) setError(failure)
        else done()
    }

    async function downloadFile(doc: GradeFilePreview) {
        if (!source) return download(doc)
        setNotice(`Đang tải ${doc.name}…`)
        setNotice(await source.download(doc) ?? '')
    }

    function addFiles(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        const form = event.currentTarget
        const data = new FormData(form)
        if (source) {
            const selected = data.getAll('files').filter((item): item is File => item instanceof File && Boolean(item.name))
            if (!selected.length || busy) return
            void run(source.upload(selected, {
                kind: String(data.get('kind')), description: String(data.get('description')).trim(),
                week: String(data.get('week') ?? ''), topic: String(data.get('topic') ?? '').trim(), reference: data.has('reference'),
            }), () => {
                setQuery('')
                setChecked([])
                setNotice(`Đã thêm ${selected.length} tài liệu.`)
                form.reset()
                add.current?.close()
            })
            return
        }
        const folders: string[] = []
        if (data.get('week')) folders.push(`week:${data.get('week')}`)
        if (data.get('topic')) folders.push(`topic:${data.get('topic')}`)
        if (data.has('reference')) folders.push('reference')
        const uploaded = data.getAll('files').flatMap(item => item instanceof File && item.name ? [{
            name: item.name, file: item, kind: String(data.get('kind')), description: String(data.get('description')).trim(),
            size: item.size, updatedAt: new Date(), folders,
        }] : [])
        if (!uploaded.length) return
        updateGradeFiles(grade, current => [...current, ...uploaded.map((doc, index) => ({ ...doc, id: `upload-${current.length + index}` }))])
        setQuery('')
        setChecked([])
        setNotice(`Đã thêm ${uploaded.length} tài liệu.`)
        event.currentTarget.reset()
        add.current?.close()
    }

    function saveDescription(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        const description = String(new FormData(event.currentTarget).get('description') ?? '').trim()
        if (source) {
            if (edit && !busy) void run(source.save(edit, description), () => editDialog.current?.close())
            return
        }
        const updatedAt = new Date()
        updateGradeFiles(grade, current => current.map(doc => doc.id === edit?.id ? { ...doc, description, updatedAt } : doc))
        editDialog.current?.close()
    }

    return (
        <>
            <div className="files-workspace">
                <TeacherFileFolders grade={grade} active={active} folder={folder} files={files}
                    weeks={weeks} topics={topics} folderName={folderName} onSelect={id => {
                        setFolder(id)
                        setChecked([])
                        setNotice('')
                    }} />
                <section className="class-card files-card" aria-labelledby="class-file-heading">
                    <header className="files-toolbar">
                        <div className="files-heading"><span className="class-row-icon"><FolderOpen aria-hidden="true" /></span><div><h2 id="class-file-heading">{folderName(folder, true)}</h2><p aria-live="polite">{inFolder.length} tài liệu{latest !== undefined && ` · Cập nhật: ${updatedDate.format(latest)}`}</p></div></div>
                        <div className="files-tools">
                            <label className="class-search"><Search aria-hidden="true" /><input type="search" aria-label="Tìm trong thư mục" placeholder={folder === 'all' ? 'Tìm tài liệu…' : `Tìm trong ${folderName(folder)}…`} value={query} onChange={event => { setQuery(event.target.value); setChecked([]) }} /></label>
                            <button type="button" className="class-button class-primary" onClick={() => add.current?.showModal()}><Plus aria-hidden="true" />Thêm tài liệu</button>
                        </div>
                    </header>
                    {notice && <p role="status" className="class-meta">{notice}</p>}
                    {checked.length > 0 && <div className="files-selection"><span aria-live="polite">Đã chọn {checked.length} tài liệu</span><button type="button" className="class-text-button" onClick={() => setChecked([])}>Bỏ chọn</button></div>}
                    <div className="files-table-wrap" role="region" aria-labelledby="class-file-heading" tabIndex={0}>
                        <table aria-labelledby="class-file-heading">
                            <thead><tr>
                                <th scope="col"><input type="checkbox" ref={selectAll} aria-label="Chọn tất cả tài liệu đang hiển thị" checked={allChecked} disabled={!visible.length} onChange={event => setChecked(event.target.checked ? visible.map(doc => doc.id) : [])} /></th>
                                <th scope="col">Tên tài liệu</th><th scope="col">Loại</th><th scope="col">Dung lượng</th>
                                <th scope="col" aria-sort={newestFirst ? 'descending' : 'ascending'} className="files-sort-header"><button type="button" onClick={() => setNewestFirst(value => !value)}>Cập nhật {newestFirst ? <ArrowDown aria-hidden="true" /> : <ArrowUp aria-hidden="true" />}</button></th>
                                <th scope="col" aria-label="Thao tác" />
                            </tr></thead>
                            <tbody>{visible.map(doc => {
                                return <tr key={doc.id} data-selected={checked.includes(doc.id) ? '' : undefined}>
                                    <td><input type="checkbox" aria-label={`Chọn ${doc.name}`} checked={checked.includes(doc.id)} onChange={event => setChecked(current => event.target.checked ? [...current, doc.id] : current.filter(id => id !== doc.id))} /></td>
                                    <th scope="row"><div className="files-document"><TeacherFileBadge name={doc.name} /><div><button type="button" data-file-action="preview" onClick={() => setPreview(doc)}>{doc.name}</button><p>{doc.description}</p></div></div></th>
                                    <td className="files-kind-cell"><span className="files-kind" data-kind={doc.kind}>{kinds[doc.kind]}</span></td>
                                    <td className="files-number files-size-cell">{fileSize(doc.size)}</td><td className="files-number files-date-cell">{updatedDate.format(doc.updatedAt)} · {updatedTime.format(doc.updatedAt)}</td>
                                    <td className="files-actions-cell"><div className="files-actions">
                                        <button type="button" className="files-icon-button" aria-label={`Xem ${doc.name}`} onClick={() => setPreview(doc)}><Eye aria-hidden="true" /></button>
                                        <button type="button" className="files-icon-button" aria-label={`Tải ${doc.name}`} onClick={() => void downloadFile(doc)}><Download aria-hidden="true" /></button>
                                        <button type="button" className="files-icon-button" aria-label={`Sửa mô tả ${doc.name}`} onClick={() => setEdit(doc)}><Ellipsis aria-hidden="true" /></button>
                                    </div></td>
                                </tr>
                            })}</tbody>
                        </table>
                    </div>
                    {!visible.length && <p className="class-empty">{query ? 'Không tìm thấy tài liệu phù hợp.' : 'Thư mục này chưa có tài liệu.'}</p>}
                </section>
            </div>
            <dialog ref={add} className="lesson-dialog class-files-form-dialog" aria-labelledby="class-file-add" onClose={() => setError('')} onCancel={event => { if (busy) event.preventDefault() }}>
                <header className="dialog-head"><span className="dialog-avatar"><Upload aria-hidden="true" /></span><div><h2 id="class-file-add">Thêm tài liệu</h2></div></header>
                <form onSubmit={addFiles}>
                    <div className="dialog-body"><div className="dialog-section files-fields">
                        <label>Tệp tài liệu<input type="file" name="files" multiple required accept={source && materialFileTypes} /></label>
                        <fieldset className="files-classification"><legend>Phân loại</legend>
                            <div className="files-classification-grid">
                                <label>Buổi học<select key={folder} name="week" defaultValue={folder.startsWith('week:') ? folder.slice(5) : ''}><option value="">Không chọn</option>{weeks.map(week => <option key={week} value={week}>Buổi {week}</option>)}</select></label>
                                <label>Chủ đề{source ? <>
                                    <input key={folder} name="topic" list="class-file-topics" maxLength={100} placeholder="Ví dụ: Đạo hàm" defaultValue={folder.startsWith('topic:') ? folder.slice(6) : ''} />
                                    <datalist id="class-file-topics">{topics.map(topic => <option key={topic} value={topic} />)}</datalist>
                                </> : <select key={folder} name="topic" defaultValue={folder.startsWith('topic:') ? folder.slice(6) : ''}><option value="">Không chọn</option>{topics.map(topic => <option key={topic}>{topic}</option>)}</select>}</label>
                            </div>
                            <label className="files-reference-choice"><input key={folder} type="checkbox" name="reference" defaultChecked={folder === 'reference'} />Thêm vào Tham khảo</label>
                        </fieldset>
                        <label>Loại tài liệu<select name="kind">{Object.entries(kinds).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
                        <label>Mô tả<textarea name="description" maxLength={250} rows={2} /></label><p>{source ? `Mọi lớp Khối ${grade} dùng chung. Mỗi tệp tối đa 50 MB. Học sinh trong khối xem được ngay.` : `Tệp dùng chung cho Khối ${grade} trong phiên xem thử này.`}</p>
                        {error && <p role="alert" className="files-error">{error}</p>}
                    </div></div>
                    <footer className="dialog-footer"><button type="button" className="class-button" disabled={busy} onClick={() => add.current?.close()}>Hủy</button><button type="submit" className="class-button class-primary" disabled={busy}>{busy ? 'Đang tải lên…' : 'Thêm vào kho khối'}</button></footer>
                </form>
            </dialog>
            <dialog ref={detail} className="lesson-dialog" aria-labelledby="class-file-preview" onClose={() => setPreview(undefined)}>
                {preview && <>
                    <header className="dialog-head"><span className="dialog-avatar"><FileText aria-hidden="true" /></span><div><h2 id="class-file-preview">Thông tin tài liệu</h2><p className="class-meta">{kinds[preview.kind]} · {fileSize(preview.size)}</p></div><form method="dialog"><button type="submit" className="dialog-close" aria-label="Đóng thông tin tài liệu" autoFocus><X aria-hidden="true" /></button></form></header>
                    <div className="dialog-body"><section className="dialog-section files-fields"><h3>{preview.name}</h3><p>{preview.description || 'Chưa có mô tả.'}</p>{!source && <p>{preview.file ? 'Tệp đã thêm trong phiên xem thử.' : 'Tài liệu minh họa. Có thể tải mô tả mẫu dạng văn bản.'}</p>}</section></div>
                    <footer className="dialog-footer"><button type="button" className="class-button" onClick={() => { void downloadFile(preview); if (source) detail.current?.close() }}><Download aria-hidden="true" />{source || preview.file ? 'Tải xuống' : 'Tải mô tả mẫu'}</button></footer>
                </>}
            </dialog>
            <dialog ref={editDialog} className="lesson-dialog" aria-labelledby="class-file-edit" onClose={() => { setEdit(undefined); setError(''); setConfirmingRemoval(false) }} onCancel={event => { if (busy) event.preventDefault() }}>
                {edit && <>
                    <header className="dialog-head"><span className="dialog-avatar"><Pencil aria-hidden="true" /></span><div><h2 id="class-file-edit">Sửa mô tả tài liệu</h2><p className="class-meta">{edit.name}</p></div></header>
                    <form onSubmit={saveDescription}>
                        <div className="dialog-body"><div className="dialog-section files-fields"><label>Mô tả<textarea name="description" defaultValue={edit.description} maxLength={250} rows={3} autoFocus /></label>
                            {confirmingRemoval && <p role="alert">Xóa tài liệu này khỏi kho Khối {grade}? Mọi lớp trong khối sẽ không còn thấy tệp. Không hoàn tác được.</p>}
                            {error && <p role="alert" className="files-error">{error}</p>}
                        </div></div>
                        <footer className="dialog-footer">
                            {source && <button type="button" className="class-button files-remove" disabled={busy} onClick={() => {
                                if (!confirmingRemoval) setConfirmingRemoval(true)
                                else void run(source.remove(edit), () => {
                                    setChecked([])
                                    setNotice(`Đã xóa ${edit.name}.`)
                                    editDialog.current?.close()
                                })
                            }}>{confirmingRemoval ? 'Xác nhận xóa' : 'Xóa tài liệu'}</button>}
                            <button type="button" className="class-button" disabled={busy} onClick={() => editDialog.current?.close()}>Hủy</button><button type="submit" className="class-button class-primary" disabled={busy}>Lưu mô tả</button>
                        </footer>
                    </form>
                </>}
            </dialog>
        </>
    )
}
