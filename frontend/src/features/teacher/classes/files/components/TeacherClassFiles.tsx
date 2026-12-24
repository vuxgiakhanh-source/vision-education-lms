import { useUploadLimits } from '../../../../../components/ActivityPulse'
import { fileBrowser, fileFields, fileCard, libraryCard, fileGrid, fileHeading, fileSelection, fileToolbar, fileTools } from '../../../../../components/materials/materialWorkspace'
import { DocumentFolders, documentWorkspace } from '../../../../../components/materials/DocumentFolders'
import { MaterialFolders, type FileLibraryNavigation } from '../../../../../components/materials/MaterialFolders'
import { MaterialFileBadge } from '../../../../../components/materials/MaterialFileBadge'
import { MaterialFilesTable } from '../../../../../components/materials/MaterialFilesTable'
import { Download, FileText, FolderOpen, Pencil, Plus, Search, Upload, X } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { searchText } from '../../../../../lib/text'
import { kinds, download, fileSize, updatedDate } from '../../../materials/gradeFiles'
import { useTeacherClassPreview } from '../../components/TeacherClassPreviewProvider'
import { useTeacherMaterialPreview } from '../../../materials/components/TeacherMaterialPreviewProvider'
import { classSessionRecords } from '../../sessions/mock/teacherClassSessions.mock'
import { materialFolders } from '../../../../../components/materials/materialFormatting'
import { materialFileTypes, materialInfo, type MaterialFields, type MaterialInfo } from '../../../materials/services/teacherMaterialService'
import type { GradeFilePreview } from '../../../materials/types/gradeFilePreview'

export type LessonTopic = { teachingWeek?: number; topic: string }

/** Kho thật. Mỗi thao tác trả về câu báo lỗi, hoặc undefined khi thành công. Không truyền thì dùng dữ liệu mẫu. */
export type FileSource = {
    files: GradeFilePreview[]
    lessons: LessonTopic[]
    upload: (files: File[], fields: MaterialFields, grade?: number) => Promise<string | undefined>
    save: (doc: GradeFilePreview, next: MaterialInfo, file?: File) => Promise<string | undefined>
    remove: (doc: GradeFilePreview) => Promise<string | undefined>
    download: (doc: GradeFilePreview) => Promise<string | undefined>
}

const classification = [
    'min-w-0 m-0 px-[.7rem] py-[.65rem] border border-[var(--teacher-card-border)] rounded-[.65rem]',
    '[&_legend]:px-[.3rem] [&_legend]:text-[#142d52] [&_legend]:font-extrabold',
    '[.teacher-material-files_&>label]:mb-[.65rem]',
].join(' ')
const classificationGrid = 'grid grid-cols-2 gap-[.65rem] [@media(max-width:480px)]:grid-cols-1'
const referenceChoice = 'flex! items-center mt-[.65rem] text-[.82rem] [&_input]:flex-none [&_input]:w-4! [&_input]:p-0!'
const gradeNotice = 'px-3! py-[.6rem]! text-start! rounded-[.6rem] bg-[#fff7e6] text-[#8a4b00]! leading-[1.45]'
const fileError = 'files-error text-[#a5232b]! text-start! p-0!'

const libraryDialog = [
    'lesson-dialog open:flex open:flex-col open:overflow-hidden!',
    '[&>form]:flex [&>form]:min-h-0 [&>form]:flex-col',
    '[&_.dialog-body]:me-[6px] [&_.dialog-body]:min-h-0 [&_.dialog-body]:overflow-auto [&_.dialog-body]:overscroll-contain',
    '[&_.dialog-body]:[scrollbar-width:thin] [&_.dialog-body]:[scrollbar-color:#bbcce5_transparent]',
].join(' ')

export function TeacherClassFiles({ grade, active, source, library, classTree, assign, initialQuery = '', status }: {
    grade: number
    active: boolean
    source?: FileSource
    library?: FileLibraryNavigation
    classTree?: Pick<FileLibraryNavigation, 'editor' | 'custom'>
    assign?: (ids: string[], done: () => void) => ReactNode
    initialQuery?: string
    status?: ReactNode
}) {
    const { material_mb: limit } = useUploadLimits()
    const { classes } = useTeacherClassPreview()
    const { gradeFiles, updateGradeFiles } = useTeacherMaterialPreview()
    const files = source?.files ?? gradeFiles[grade] ?? []
    const [collapsed, setCollapsed] = useState(false)
    const documents = !library?.referenceOnly
    const [currentFolder, setFolder] = useState(!source && grade === 12 ? 'week:17' : 'all')
    const customNames = new Map((library ?? classTree)?.custom?.map(node => [node.id, node.name]))
    const folder = currentFolder.startsWith('f-') && !customNames.has(currentFolder) ? 'all' : currentFolder
    const [query, setQuery] = useState(initialQuery)
    const [kind, setKind] = useState('')
    const [topic, setTopic] = useState('')
    const [newestFirst, setNewestFirst] = useState(true)
    const [checked, setChecked] = useState<string[]>([])
    const [preview, setPreview] = useState<GradeFilePreview>()
    const [edit, setEdit] = useState<GradeFilePreview>()
    const [editGrade, setEditGrade] = useState(0)
    const [replacement, setReplacement] = useState<File>()
    const [notice, setNotice] = useState('')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const [confirmingRemoval, setConfirmingRemoval] = useState(false)
    const add = useRef<HTMLDialogElement>(null)
    const addBody = useRef<HTMLDivElement>(null)
    const detail = useRef<HTMLDialogElement>(null)
    const editDialog = useRef<HTMLDialogElement>(null)
    const replaceInput = useRef<HTMLInputElement>(null)
    const gradeClasses = classes.filter(entry => entry.grade === grade)
    const sessions: LessonTopic[] = source?.lessons ?? gradeClasses.flatMap(entry => entry.schedule ?? classSessionRecords.filter(session => session.owner === entry.id))
    const fileFolders = files.flatMap(doc => doc.folders)
    const weeks = [...new Set([
        ...sessions.flatMap(session => session.teachingWeek === undefined ? [] : [session.teachingWeek]),
        ...fileFolders.filter(id => id.startsWith('week:')).map(id => Number(id.slice(5))),
    ])].sort((first, second) => first - second)
    const defaultTopics = source ? [] : grade === 12 ? ['Đạo hàm', 'Ứng dụng đạo hàm', 'Khác'] : ['Khác']
    const topics = [...new Set([...defaultTopics, ...fileFolders.filter(id => id.startsWith('topic:')).map(id => id.slice(6))])]
    const selectedTopic = library?.referenceOnly && topics.includes(topic) ? topic : ''
    const inFolder = files.filter(doc => folder === 'all' || (folder === 'unassigned'
        ? !doc.folders.some(id => id.startsWith('week:'))
        : doc.folders.includes(folder)))
    const latest = inFolder.length ? Math.max(...inFolder.map(doc => doc.updatedAt.getTime())) : undefined
    const visible = inFolder.filter(doc => (!kind || doc.kind === kind) &&
        (!selectedTopic || doc.folders.includes(`topic:${selectedTopic}`)) &&
        searchText([doc.name, doc.description, ...doc.folders.map(id => folderName(id))].join(' ')).includes(searchText(query)))
        .sort((a, b) => (newestFirst ? 1 : -1) * (b.updatedAt.getTime() - a.updatedAt.getTime()))
    const heading = library?.referenceOnly ? 'Tài liệu tham khảo' : folderName(folder, true)
    const editInfo = edit && materialInfo(edit, grade)
    // Đuôi tệp giữ nguyên để tệp tải về vẫn mở đúng; cô chỉ sửa phần tên.
    // Thay tệp khác định dạng thì đuôi theo tệp mới, phần chữ cô đặt vẫn giữ (người dùng chốt 23/12/2026).
    const editSuffix = (replacement ? replacement.name.match(/\.[^.]+$/)?.[0].toLowerCase() : edit?.name.match(/\.[^.]+$/)?.[0]) ?? ''

    useEffect(() => {
        if (preview) detail.current?.showModal()
    }, [preview])
    useEffect(() => {
        if (edit) editDialog.current?.showModal()
    }, [edit])
    useEffect(() => {
        // Lỗi nằm cuối hộp thoại dài, nhất là trên điện thoại: cuộn tới để cô thấy ngay.
        if (error) editDialog.current?.querySelector('.files-error')?.scrollIntoView({ block: 'nearest' })
    }, [error])
    function folderName(id: string, full = false) {
        if (id.startsWith('f-')) return customNames.get(id) ?? ''
        if (id === 'all') return 'Tất cả tài liệu'
        if (id === 'reference') return library ? 'Tài liệu tham khảo' : 'Tham khảo'
        if (id === 'unassigned') return 'Chưa gắn buổi'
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

    async function downloadSelected() {
        if (!source || busy) return
        setBusy(true)
        setNotice('Đang tải các tệp đã chọn…')
        const failures: string[] = []
        for (const doc of visible.filter(file => checked.includes(file.id))) {
            const failure = await source.download(doc)
            if (failure) failures.push(failure)
        }
        setBusy(false)
        setNotice(failures.join(' '))
    }

    function addFiles(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        const form = event.currentTarget
        const data = new FormData(form)
        if (source) {
            const selected = data.getAll('files').filter((item): item is File => item instanceof File && Boolean(item.name))
            if (!selected.length || busy) return
            if (selected.some(file => file.size > limit * 1_000_000)) {
                setError(`Mỗi tài liệu tối đa ${limit} MB.`)
                return
            }
            void run(source.upload(selected, {
                kind: String(data.get('kind')), description: String(data.get('description')).trim(),
                week: String(data.get('week') ?? ''), topic: String(data.get('topic') ?? '').trim(), reference: data.has('reference'),
            }, library ? Number(data.get('grade')) : grade), () => {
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

    function saveFile(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (!edit || !editInfo || busy) return
        const data = new FormData(event.currentTarget)
        const week = String(data.get('week') ?? '')
        const next: MaterialInfo = {
            name: String(data.get('name') ?? '').trim() + editSuffix,
            grade: library ? Number(data.get('grade')) : editInfo.grade,
            kind: String(data.get('kind')),
            description: String(data.get('description') ?? '').trim(),
            teaching_week: week ? Number(week) : null,
            topic: String(data.get('topic') ?? '').trim() || null,
            is_reference: data.has('reference'),
        }
        if (source) {
            void run(source.save(edit, next, replacement), () => {
                setNotice(replacement ? `Đã thay tệp và lưu ${next.name}.` : `Đã lưu ${next.name}.`)
                editDialog.current?.close()
            })
            return
        }
        updateGradeFiles(grade, current => current.map(doc => doc.id === edit.id ? {
            ...doc, name: next.name, kind: next.kind, description: next.description, updatedAt: new Date(),
            folders: materialFolders(next.teaching_week, next.topic, next.is_reference),
        } : doc))
        editDialog.current?.close()
    }

    function selectFolder(id: string) {
        setFolder(id)
        setChecked([])
        setNotice('')
    }

    return (
        <div className={fileBrowser}>
            <div className={documents ? documentWorkspace : fileGrid} data-collapsed={collapsed}>
                {documents ? <DocumentFolders grade={grade} grades={library?.grades.map(g => g.id) ?? []}
                    onGrade={library?.onSelectGrade} editor={(library ?? classTree)?.editor} custom={(library ?? classTree)?.custom}
                    folder={folder} files={files}
                    folderName={folderName} onSelect={selectFolder} collapsed={collapsed}
                    onToggle={() => setCollapsed(value => !value)} />
                    : <MaterialFolders grade={grade} active={active} folder={folder} files={files} library={library}
                        hideReferenceFolder={Boolean(library)} weeks={weeks} topics={topics}
                        folderName={folderName} onSelect={selectFolder} />}
                <section className={library ? libraryCard(library.referenceOnly) : fileCard} aria-labelledby="class-file-heading">
                    <header className={fileToolbar}>
                        <div className={fileHeading}><span className="class-row-icon"><FolderOpen aria-hidden="true" /></span><div><h2 id="class-file-heading">{heading}</h2><p aria-live="polite">{library && (grade ? `Khối ${grade} · ` : 'Tất cả khối · ')}{inFolder.length} tài liệu{latest !== undefined && ` · Cập nhật: ${updatedDate.format(latest)}`}</p></div></div>
                        <div className={fileTools}>
                            <label className="class-search"><Search aria-hidden="true" /><input type="search" aria-label="Tìm trong thư mục" placeholder={folder === 'all' ? 'Tìm tài liệu…' : `Tìm trong ${folderName(folder)}…`} value={query} onChange={event => { setQuery(event.target.value); setChecked([]) }} /></label>
                            {library?.referenceOnly && <select className="class-button" aria-label="Chủ đề" value={selectedTopic} onChange={event => { setTopic(event.target.value); setChecked([]) }}>
                                <option value="">Tất cả chủ đề</option>
                                {topics.toSorted((a, b) => a.localeCompare(b, 'vi')).map(item => <option key={item} value={item}>{item}</option>)}
                            </select>}
                            {library && <select className="class-button" aria-label="Loại tài liệu" value={kind} onChange={event => { setKind(event.target.value); setChecked([]) }}>
                                <option value="">Mọi loại tài liệu</option>
                                {Object.entries(kinds).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                            </select>}
                            <button type="button" className="class-button class-primary [background:var(--dashboard-action-fill)]! hover:[background:#174f91]!" disabled={busy} onClick={() => {
                                add.current?.showModal()
                                addBody.current?.scrollTo(0, 0)
                            }}><Plus aria-hidden="true" />Thêm tài liệu</button>
                        </div>
                    </header>
                    {notice && <p role="status" className="class-meta">{notice}</p>}
                    {status}
                    {checked.length > 0 && <div className={library ? fileSelection + ' flex-wrap' : fileSelection}><span aria-live="polite">Đã chọn {checked.length} tài liệu</span>
                        {assign?.(checked, () => setChecked([]))}
                        {library && <button type="button" className="class-text-button" disabled={busy} onClick={() => void downloadSelected()}><Download aria-hidden="true" />Tải các tệp đã chọn</button>}
                        <button type="button" className="class-text-button" onClick={() => setChecked([])}>Bỏ chọn</button></div>}
                    <MaterialFilesTable library={!!library} headingId="class-file-heading" files={visible} checked={checked} newestFirst={newestFirst}
                        onChecked={setChecked} onSort={() => setNewestFirst(value => !value)}
                        onPreview={setPreview} onDownload={doc => void downloadFile(doc)} onEdit={doc => {
                            setEditGrade(doc.grade ?? grade)
                            setEdit(doc)
                        }}
                        describe={doc => library && !grade && doc.grade
                            ? `Khối ${doc.grade}${doc.description ? ' · ' + doc.description : ''}`
                            : doc.description} />
                    {!status && !visible.length && <p className="class-empty">{query || kind || selectedTopic ? 'Không tìm thấy tài liệu phù hợp.' : 'Thư mục này chưa có tài liệu.'}</p>}
                </section>
            </div>
            <dialog ref={add} className={library ? libraryDialog : 'lesson-dialog'} aria-labelledby="class-file-add" onClose={() => setError('')} onCancel={event => { if (busy) event.preventDefault() }}>
                <header className="dialog-head"><span className="dialog-avatar"><Upload aria-hidden="true" /></span><div><h2 id="class-file-add">Thêm tài liệu</h2></div></header>
                <form onSubmit={addFiles}>
                    <div ref={addBody} className="dialog-body"><div className={fileFields}>
                        <p id="class-file-scope">{source ? `Mọi lớp cùng khối dùng chung. Mỗi tệp tối đa ${limit} MB. Học sinh trong khối xem được ngay.` : `Tệp dùng chung cho Khối ${grade} trong phiên xem thử này.`}</p>
                        <label>Tệp tài liệu<input aria-describedby="class-file-scope" type="file" name="files" multiple required accept={source && materialFileTypes} /></label>
                        <fieldset className={classification}><legend>Phân loại</legend>
                            {library && <label>Khối<select name="grade" defaultValue={grade || ''} required onChange={event => {
                                const week = event.currentTarget.form?.elements.namedItem('week')
                                if (week instanceof HTMLInputElement) week.value = ''
                            }}><option value="">Chọn khối</option>{library.grades.map(({ id }) => <option key={id} value={id}>Khối {id}</option>)}</select></label>}
                            <div className={classificationGrid}>
                                <label>Buổi học{library ? <>
                                    <input key={folder} type="number" name="week" min={1} max={1000} list="class-file-weeks" placeholder="Không bắt buộc" defaultValue={folder.startsWith('week:') ? folder.slice(5) : ''} />
                                    <datalist id="class-file-weeks">{weeks.map(week => <option key={week} value={week} />)}</datalist>
                                </> : <select key={folder} name="week" defaultValue={folder.startsWith('week:') ? folder.slice(5) : ''}><option value="">Không chọn</option>{weeks.map(week => <option key={week} value={week}>Buổi {week}</option>)}</select>}</label>
                                <label>Chủ đề{source ? <>
                                    <input key={folder} name="topic" list="class-file-topics" maxLength={100} placeholder="Ví dụ: Đạo hàm" defaultValue={folder.startsWith('topic:') ? folder.slice(6) : ''} />
                                    <datalist id="class-file-topics">{topics.map(topic => <option key={topic} value={topic} />)}</datalist>
                                </> : <select key={folder} name="topic" defaultValue={folder.startsWith('topic:') ? folder.slice(6) : ''}><option value="">Không chọn</option>{topics.map(topic => <option key={topic}>{topic}</option>)}</select>}</label>
                            </div>
                            <label className={referenceChoice}><input key={folder} type="checkbox" name="reference" defaultChecked={library?.referenceOnly || folder === 'reference'} />Thêm vào Tham khảo</label>
                        </fieldset>
                        <label>Loại tài liệu<select name="kind">{Object.entries(kinds).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
                        <label>Mô tả<textarea name="description" maxLength={250} rows={2} /></label>
                        {error && <p role="alert" className={fileError}>{error}</p>}
                    </div></div>
                    <footer className="dialog-footer"><button type="button" className="class-button" disabled={busy} onClick={() => add.current?.close()}>Hủy</button><button type="submit" className="class-button class-primary" disabled={busy}>{busy ? 'Đang tải lên…' : 'Thêm vào kho khối'}</button></footer>
                </form>
            </dialog>
            <dialog ref={detail} className="lesson-dialog" aria-labelledby="class-file-preview" onClose={() => setPreview(undefined)}>
                {preview && <>
                    <header className="dialog-head"><span className="dialog-avatar"><FileText aria-hidden="true" /></span><div><h2 id="class-file-preview">Thông tin tài liệu</h2><p className="class-meta">{kinds[preview.kind]} · {fileSize(preview.size)}</p></div><form method="dialog"><button type="submit" className="dialog-close" aria-label="Đóng thông tin tài liệu" autoFocus><X aria-hidden="true" /></button></form></header>
                    <div className="dialog-body"><section className={fileFields}><h3>{preview.name}</h3><p>{preview.description || 'Chưa có mô tả.'}</p>{!source && <p>{preview.file ? 'Tệp đã thêm trong phiên xem thử.' : 'Tài liệu minh họa. Có thể tải mô tả mẫu dạng văn bản.'}</p>}</section></div>
                    <footer className="dialog-footer"><button type="button" className="class-button" onClick={() => { void downloadFile(preview); if (source) detail.current?.close() }}><Download aria-hidden="true" />{source || preview.file ? 'Tải xuống' : 'Tải mô tả mẫu'}</button></footer>
                </>}
            </dialog>
            <dialog ref={editDialog} className="lesson-dialog" aria-labelledby="class-file-edit" onClose={() => { setEdit(undefined); setReplacement(undefined); setError(''); setConfirmingRemoval(false) }} onCancel={event => { if (busy) event.preventDefault() }}>
                {edit && editInfo && <>
                    <header className="dialog-head"><span className="dialog-avatar"><Pencil aria-hidden="true" /></span><div><h2 id="class-file-edit">Sửa tài liệu</h2>
                        <p className="class-meta">{edit.name} · Khối {editInfo.grade}{editInfo.teaching_week !== null && ` · Buổi ${editInfo.teaching_week}`}</p></div></header>
                    <form onSubmit={saveFile}>
                        <div className="dialog-body"><div className={fileFields}>
                            <p id="class-file-edit-scope">{source ? 'Sửa tên, phân loại hoặc thay tệp mới. Thay đổi' : 'Sửa tên và phân loại. Tệp đã tải lên giữ nguyên, thay đổi'} hiện ngay cho cô, trợ giảng và học sinh.</p>
                            <label>Tên tài liệu<span className="flex items-center gap-2 [&_input]:flex-1 [&_span]:flex-none [&_span]:text-[#5b6b85] [&_span]:text-[.85rem]">
                                <input name="name" required maxLength={255 - editSuffix.length} defaultValue={editSuffix ? edit.name.slice(0, -editSuffix.length) : edit.name} aria-describedby="class-file-edit-scope" autoFocus />
                                {editSuffix && <span>{editSuffix}</span>}
                            </span></label>
                            {source && <div className="grid gap-[.35rem] [&>span:first-child]:font-[750]"><span>Tệp</span>
                                <div className="flex items-center gap-[.65rem] px-3 py-[.6rem] border border-[#d7e1ef] rounded-xl bg-[#f6f8fc] [&_button]:flex-none [&_button]:whitespace-nowrap">
                                    <MaterialFileBadge name={(replacement ?? edit).name} />
                                    <span className="grid min-w-0 flex-1 wrap-anywhere [&_small]:text-[#5b6b85] [&_small]:text-[.8rem]"><b>{replacement?.name ?? edit.name}</b>
                                        <small>{replacement ? `Tệp mới · ${fileSize(replacement.size)} · thay cho ${edit.name} (${fileSize(edit.size)})` : `${fileSize(edit.size)} · cập nhật ${updatedDate.format(edit.updatedAt)}`}</small></span>
                                    {replacement
                                        ? <button type="button" className="class-button" disabled={busy} onClick={() => { setReplacement(undefined); setError('') }}>Bỏ chọn</button>
                                        : <button type="button" className="class-button" disabled={busy} onClick={() => replaceInput.current?.click()}>Thay tệp…</button>}
                                    <input ref={replaceInput} type="file" hidden accept={materialFileTypes} aria-label={`Chọn tệp thay cho ${edit.name}`} onChange={event => {
                                        const file = event.currentTarget.files?.[0]
                                        event.currentTarget.value = ''
                                        if (!file) return
                                        const suffix = file.name.match(/\.[^.]+$/)?.[0].toLowerCase() ?? ''
                                        if (!materialFileTypes.split(',').includes(suffix)) {
                                            setError('Kho nhận tệp PDF, Word, PowerPoint, Excel và ảnh PNG, JPG.')
                                            return
                                        }
                                        if (file.size > limit * 1_000_000) {
                                            setError(`Mỗi tài liệu tối đa ${limit} MB.`)
                                            return
                                        }
                                        setError('')
                                        setReplacement(file)
                                    }} />
                                </div>
                                {replacement && <p role="status" className={gradeNotice}>Khi lưu, tệp mới thay tệp cũ ở mọi buổi, thư mục và lớp đang dùng. Học sinh mở lại sẽ nhận bản mới. {editSuffix.toLowerCase() === (edit.name.match(/\.[^.]+$/)?.[0] ?? '').toLowerCase() ? 'Tên tài liệu giữ nguyên.' : `Tên giữ nguyên, đuôi đổi thành ${editSuffix}.`}</p>}
                            </div>}
                            <fieldset className={classification}><legend>Phân loại</legend>
                                {library && <label>Khối<select name="grade" value={editGrade} required onChange={event => {
                                    // Buổi 2 của khối này khác Buổi 2 của khối kia: bỏ buổi và chủ đề để cô chọn lại.
                                    // Chọn lại khối ban đầu thì trả về giá trị đã lưu, không âm thầm xóa.
                                    const next = Number(event.target.value)
                                    const original = next === editInfo.grade
                                    const form = event.currentTarget.form
                                    for (const [field, saved] of [['week', editInfo.teaching_week], ['topic', editInfo.topic]] as const) {
                                        const input = form?.elements.namedItem(field)
                                        if (input instanceof HTMLInputElement || input instanceof HTMLSelectElement) input.value = original ? String(saved ?? '') : ''
                                    }
                                    setEditGrade(next)
                                }}>{library.grades.map(({ id }) => <option key={id} value={id}>Khối {id}</option>)}</select></label>}
                                <div className={classificationGrid}>
                                    <label>Buổi học{library ? <>
                                        <input type="number" name="week" min={1} max={1000} list={editGrade === grade ? 'class-file-edit-weeks' : undefined} placeholder="Không bắt buộc" defaultValue={editInfo.teaching_week ?? ''} />
                                        <datalist id="class-file-edit-weeks">{weeks.map(week => <option key={week} value={week} />)}</datalist>
                                    </> : <select name="week" defaultValue={editInfo.teaching_week ?? ''}><option value="">Không chọn</option>
                                        {[...new Set([...weeks, ...(editInfo.teaching_week === null ? [] : [editInfo.teaching_week])])].sort((a, b) => a - b)
                                            .map(week => <option key={week} value={week}>Buổi {week}</option>)}</select>}</label>
                                    <label>Chủ đề{source ? <>
                                        <input name="topic" list={editGrade === editInfo.grade ? 'class-file-edit-topics' : undefined} maxLength={100} placeholder="Ví dụ: Đạo hàm" defaultValue={editInfo.topic ?? ''} />
                                        <datalist id="class-file-edit-topics">{topics.map(topic => <option key={topic} value={topic} />)}</datalist>
                                    </> : <select name="topic" defaultValue={editInfo.topic ?? ''}><option value="">Không chọn</option>{topics.map(topic => <option key={topic}>{topic}</option>)}</select>}</label>
                                </div>
                                <label className={referenceChoice}><input type="checkbox" name="reference" defaultChecked={editInfo.is_reference} />Thêm vào Tham khảo</label>
                                {editGrade !== editInfo.grade && <p role="status" className={gradeNotice}>Đã chuyển sang Khối {editGrade}. Hãy chọn lại Buổi học và Chủ đề cho Khối {editGrade}. Tài liệu rời thư mục hiện tại của Khối {editInfo.grade}.</p>}
                            </fieldset>
                            <label>Loại tài liệu<select name="kind" defaultValue={editInfo.kind}>{Object.entries(kinds).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
                            <label>Mô tả<textarea name="description" defaultValue={edit.description} maxLength={250} rows={2} /></label>
                            {confirmingRemoval && <p role="alert">Xóa tài liệu này khỏi kho Khối {edit.grade ?? grade}? Mọi lớp trong khối sẽ không còn thấy tệp. Không hoàn tác được.</p>}
                            {error && <p role="alert" className={fileError}>{error}</p>}
                        </div></div>
                        <footer className="dialog-footer">
                            {source && <button type="button" className="class-button me-auto" disabled={busy} onClick={() => {
                                if (!confirmingRemoval) setConfirmingRemoval(true)
                                else void run(source.remove(edit), () => {
                                    setChecked([])
                                    setNotice(`Đã xóa ${edit.name}.`)
                                    editDialog.current?.close()
                                })
                            }}>{confirmingRemoval ? 'Xác nhận xóa' : 'Xóa tài liệu'}</button>}
                            <button type="button" className="class-button" disabled={busy} onClick={() => editDialog.current?.close()}>Hủy</button><button type="submit" className="class-button class-primary" disabled={busy}>{busy ? 'Đang lưu…' : 'Lưu thay đổi'}</button>
                        </footer>
                    </form>
                </>}
            </dialog>
        </div>
    )
}
