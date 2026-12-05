import './TeacherClassFiles.css'
import { ArrowDown, ArrowUp, Bookmark, CalendarDays, ChevronDown, ChevronRight, Download, Ellipsis, Eye, FileText, Folder, FolderOpen, Layers, Pencil, Plus, Search, Upload, X } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { searchText } from '../../../../../lib/text'
import { CENTER_TIME_ZONE } from '../../../../../lib/date'
import { useTeacherClassPreview } from '../../components/TeacherClassPreviewProvider'
import { classSessionRecords } from '../../sessions/mock/teacherClassSessions.mock'
import type { GradeFilePreview } from '../types/gradeFilePreview'

const kinds: Record<string, string> = { lesson: 'Bài giảng', exercise: 'Bài tập', review: 'Đề ôn tập', summary: 'Tóm tắt', other: 'Tài liệu khác' }
const number = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 })
const updatedDate = new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: CENTER_TIME_ZONE })
const updatedTime = new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: CENTER_TIME_ZONE })

function fileSize(size: number) {
    return size >= 1e6 ? `${number.format(size / 1e6)} MB` : size >= 1e3 ? `${number.format(size / 1e3)} KB` : `${size} B`
}

function download(doc: GradeFilePreview) {
    const blob = doc.file ?? new Blob([`${doc.name}\n${doc.description}\nLoại: ${kinds[doc.kind]}`], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = doc.file ? doc.name : `${doc.name.replace(/\.[^.]+$/, '')} - mô tả mẫu.txt`
    anchor.click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export function TeacherClassFiles({ grade, active }: { grade: number; active: boolean }) {
    const { classes, gradeFiles, updateGradeFiles } = useTeacherClassPreview()
    const files = gradeFiles[grade] ?? []
    const [folder, setFolder] = useState(grade === 12 ? 'week:17' : 'all')
    const [query, setQuery] = useState('')
    const [newestFirst, setNewestFirst] = useState(true)
    const [checked, setChecked] = useState<string[]>([])
    const [showFolders, setShowFolders] = useState(false)
    const [preview, setPreview] = useState<GradeFilePreview>()
    const [edit, setEdit] = useState<GradeFilePreview>()
    const [notice, setNotice] = useState('')
    const add = useRef<HTMLDialogElement>(null)
    const detail = useRef<HTMLDialogElement>(null)
    const editDialog = useRef<HTMLDialogElement>(null)
    const selectAll = useRef<HTMLInputElement>(null)
    const weekList = useRef<HTMLDivElement>(null)
    const gradeClasses = classes.filter(entry => entry.grade === grade)
    const sessions = gradeClasses.flatMap(entry => entry.schedule ?? classSessionRecords.filter(session => session.owner === entry.id))
    const fileFolders = files.flatMap(doc => doc.folders)
    const weeks = [...new Set([
        ...sessions.flatMap(session => session.teachingWeek === undefined ? [] : [session.teachingWeek]),
        ...fileFolders.filter(id => id.startsWith('week:')).map(id => Number(id.slice(5))),
    ])].sort((first, second) => first - second)
    const defaultTopics = grade === 12 ? ['Đạo hàm', 'Ứng dụng đạo hàm', 'Khác'] : ['Khác']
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
    useEffect(() => {
        if (!active || !weekList.current) return
        const list = weekList.current
        const current = list.querySelector('[aria-current="true"]')
        if (!current?.getClientRects().length) return
        const item = current.getBoundingClientRect()
        const viewport = list.getBoundingClientRect()
        if (item.top < viewport.top || item.bottom > viewport.bottom) {
            list.scrollTop += item.top - viewport.top - (viewport.height - item.height) / 2
        }
    }, [active, folder, showFolders])

    function folderName(id: string, full = false) {
        if (id === 'all') return 'Tất cả tài liệu'
        if (id === 'reference') return 'Tham khảo'
        if (id.startsWith('topic:')) return id.slice(6)
        const week = id.slice(5)
        const matching = new Set(sessions.filter(session => session.teachingWeek === Number(week)).map(session => session.topic))
        const topic = grade === 12 && week === '17' ? 'Đạo hàm và ứng dụng' : matching.size === 1 ? [...matching][0] : undefined
        return `Buổi ${week}${full && topic ? ` – ${topic}` : ''}`
    }

    function folderButton(id: string) {
        const Icon = id === 'reference' ? Bookmark : Folder
        return <button key={id} type="button" className="files-folder-row" aria-current={folder === id ? true : undefined} onClick={() => {
            setFolder(id)
            setChecked([])
            setNotice('')
        }}><Icon aria-hidden="true" /><span>{folderName(id)}</span><span className="files-folder-count">{id === 'all' ? files.length : files.filter(doc => doc.folders.includes(id)).length}</span></button>
    }

    function addFiles(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        const data = new FormData(event.currentTarget)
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
        const updatedAt = new Date()
        updateGradeFiles(grade, current => current.map(doc => doc.id === edit?.id ? { ...doc, description, updatedAt } : doc))
        editDialog.current?.close()
    }

    return (
        <>
            <div className="files-workspace">
                <aside className="class-card files-card" aria-label="Thư mục tài liệu khối">
                    <header className="files-heading files-tree-heading"><span className="class-row-icon"><Folder aria-hidden="true" /></span><div><h2>Tài liệu Khối {grade}</h2></div></header>
                    <button className="class-button files-mobile-folders" type="button" aria-expanded={showFolders} aria-controls="class-file-folders" onClick={() => setShowFolders(value => !value)}>Chọn thư mục <ChevronDown aria-hidden="true" /></button>
                    <nav id="class-file-folders" className="files-folders" aria-label="Thư mục tài liệu khối">
                        <div>{folderButton('all')}</div>
                        {weeks.length > 0 && <details open><summary className="files-folder-row"><ChevronRight aria-hidden="true" /><CalendarDays aria-hidden="true" /><span>Theo buổi học</span></summary><div className="files-folder-children" id="teacher-class-files-sessions" ref={weekList}>{weeks.map(week => folderButton(`week:${week}`))}</div></details>}
                        <details open><summary className="files-folder-row"><ChevronRight aria-hidden="true" /><Layers aria-hidden="true" /><span>Theo chủ đề</span></summary><div className="files-folder-children">{topics.map(topic => folderButton(`topic:${topic}`))}</div></details>
                        <div>{folderButton('reference')}</div>
                    </nav>
                </aside>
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
                                const ext = doc.name.match(/\.([a-z\d]{1,5})$/i)?.[1].toUpperCase() ?? 'TỆP'
                                return <tr key={doc.id} data-selected={checked.includes(doc.id) ? '' : undefined}>
                                    <td><input type="checkbox" aria-label={`Chọn ${doc.name}`} checked={checked.includes(doc.id)} onChange={event => setChecked(current => event.target.checked ? [...current, doc.id] : current.filter(id => id !== doc.id))} /></td>
                                    <th scope="row"><div className="files-document"><span className="files-badge" data-ext={ext} aria-hidden="true"><span>{ext}</span></span><div><button type="button" data-file-action="preview" onClick={() => setPreview(doc)}>{doc.name}</button><p>{doc.description}</p></div></div></th>
                                    <td className="files-kind-cell"><span className="files-kind" data-kind={doc.kind}>{kinds[doc.kind]}</span></td>
                                    <td className="files-number files-size-cell">{fileSize(doc.size)}</td><td className="files-number files-date-cell">{updatedDate.format(doc.updatedAt)} · {updatedTime.format(doc.updatedAt)}</td>
                                    <td className="files-actions-cell"><div className="files-actions">
                                        <button type="button" className="files-icon-button" aria-label={`Xem ${doc.name}`} onClick={() => setPreview(doc)}><Eye aria-hidden="true" /></button>
                                        <button type="button" className="files-icon-button" aria-label={`Tải ${doc.name}`} onClick={() => download(doc)}><Download aria-hidden="true" /></button>
                                        <button type="button" className="files-icon-button" aria-label={`Sửa mô tả ${doc.name}`} onClick={() => setEdit(doc)}><Ellipsis aria-hidden="true" /></button>
                                    </div></td>
                                </tr>
                            })}</tbody>
                        </table>
                    </div>
                    {!visible.length && <p className="class-empty">{query ? 'Không tìm thấy tài liệu phù hợp.' : 'Thư mục này chưa có tài liệu.'}</p>}
                </section>
            </div>
            <dialog ref={add} className="lesson-dialog class-files-form-dialog" aria-labelledby="class-file-add">
                <header className="dialog-head"><span className="dialog-avatar"><Upload aria-hidden="true" /></span><div><h2 id="class-file-add">Thêm tài liệu</h2></div></header>
                <form onSubmit={addFiles}>
                    <div className="dialog-body"><div className="dialog-section files-fields">
                        <label>Tệp tài liệu<input type="file" name="files" multiple required /></label>
                        <fieldset className="files-classification"><legend>Phân loại</legend>
                            <div className="files-classification-grid">
                                <label>Buổi học<select key={folder} name="week" defaultValue={folder.startsWith('week:') ? folder.slice(5) : ''}><option value="">Không chọn</option>{weeks.map(week => <option key={week} value={week}>Buổi {week}</option>)}</select></label>
                                <label>Chủ đề<select key={folder} name="topic" defaultValue={folder.startsWith('topic:') ? folder.slice(6) : ''}><option value="">Không chọn</option>{topics.map(topic => <option key={topic}>{topic}</option>)}</select></label>
                            </div>
                            <label className="files-reference-choice"><input key={folder} type="checkbox" name="reference" defaultChecked={folder === 'reference'} />Thêm vào Tham khảo</label>
                        </fieldset>
                        <label>Loại tài liệu<select name="kind">{Object.entries(kinds).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
                        <label>Mô tả<textarea name="description" maxLength={250} rows={2} /></label><p>Tệp dùng chung cho Khối {grade} trong phiên xem thử này.</p>
                    </div></div>
                    <footer className="dialog-footer"><button type="button" className="class-button" onClick={() => add.current?.close()}>Hủy</button><button type="submit" className="class-button class-primary">Thêm vào kho khối</button></footer>
                </form>
            </dialog>
            <dialog ref={detail} className="lesson-dialog" aria-labelledby="class-file-preview" onClose={() => setPreview(undefined)}>
                {preview && <>
                    <header className="dialog-head"><span className="dialog-avatar"><FileText aria-hidden="true" /></span><div><h2 id="class-file-preview">Thông tin tài liệu</h2><p className="class-meta">{kinds[preview.kind]} · {fileSize(preview.size)}</p></div><form method="dialog"><button type="submit" className="dialog-close" aria-label="Đóng thông tin tài liệu" autoFocus><X aria-hidden="true" /></button></form></header>
                    <div className="dialog-body"><section className="dialog-section files-fields"><h3>{preview.name}</h3><p>{preview.description || 'Chưa có mô tả.'}</p><p>{preview.file ? 'Tệp đã thêm trong phiên xem thử.' : 'Tài liệu minh họa. Có thể tải mô tả mẫu dạng văn bản.'}</p></section></div>
                    <footer className="dialog-footer"><button type="button" className="class-button" onClick={() => download(preview)}><Download aria-hidden="true" />{preview.file ? 'Tải xuống' : 'Tải mô tả mẫu'}</button></footer>
                </>}
            </dialog>
            <dialog ref={editDialog} className="lesson-dialog" aria-labelledby="class-file-edit" onClose={() => setEdit(undefined)}>
                {edit && <>
                    <header className="dialog-head"><span className="dialog-avatar"><Pencil aria-hidden="true" /></span><div><h2 id="class-file-edit">Sửa mô tả tài liệu</h2><p className="class-meta">{edit.name}</p></div></header>
                    <form onSubmit={saveDescription}>
                        <div className="dialog-body"><div className="dialog-section files-fields"><label>Mô tả<textarea name="description" defaultValue={edit.description} maxLength={250} rows={3} autoFocus /></label></div></div>
                        <footer className="dialog-footer"><button type="button" className="class-button" onClick={() => editDialog.current?.close()}>Hủy</button><button type="submit" className="class-button class-primary">Lưu mô tả</button></footer>
                    </form>
                </>}
            </dialog>
        </>
    )
}
