'use client'

import { primaryButton } from '../../../../components/buttonClasses'
import { DialogHead } from '../../../../components/DialogHead'
import { RetryButton } from '../../../../components/RetryButton'
import { useLiveRevision } from '../../../../lib/useLiveRevision'
import { MaterialTabs, type StudentMaterialTab } from '../../../../components/materials/MaterialTabs'
import { Download, FileText, Folder, FolderOpen, Search } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { StudentPageBanner } from '../../../../components/layout/student/StudentPageBanner'
import { MaterialFilesTable } from '../../../../components/materials/MaterialFilesTable'
import { fileBrowser, fileFields, fileCard, fileHeading, fileSelection, fileToolbar, fileTools, workspaceContainer } from '../../../../components/materials/materialWorkspace'
import { DocumentFolders, documentWorkspace } from '../../../../components/materials/DocumentFolders'
import { folderIndex } from '../../../../components/materials/folderIndex'
import { fileSize, kinds, materialFolders, updatedDate } from '../../../../components/materials/materialFormatting'
import { parseCenterDateTime } from '../../../../lib/date'
import { searchText } from '../../../../lib/text'
import { usePhone } from '../../../../lib/usePhone'
import { StudentPhoneMaterials } from '../components/StudentPhoneMaterials'
import { downloadStudentMaterial, getStudentMaterials, type StudentMaterial, type StudentMaterialLibrary } from '../services/studentMaterialService'
import styles from './studentMaterialsPageClasses'

function standardFolderName(folder: string) {
    if (folder === 'all') return 'Tất cả tài liệu'
    if (folder === 'reference') return 'Tài liệu tham khảo'
    if (folder === 'unassigned') return 'Chưa gắn buổi'
    if (folder.startsWith('week:')) return 'Buổi ' + folder.slice(5)
    return folder.slice(6)
}

function fileRow(material: StudentMaterial, ancestors: string[]) {
    return {
        id: String(material.id), name: material.name, description: material.description,
        kind: material.kind, size: material.size_bytes, updatedAt: new Date(parseCenterDateTime(material.updated_at)),
        folders: [...materialFolders(material.teaching_week, material.topic, material.is_reference), ...ancestors],
        material,
    }
}

type StudentFile = ReturnType<typeof fileRow>

function libraryGrades(current: number | null | undefined) {
    // Mọi học sinh đang học xem được tài liệu cả ba khối (người dùng chốt 23/12).
    return current == null ? [] : [12, 11, 10]
}

function StudentMaterialFiles({ initialQuery, library, referenceOnly, week, grade, onGrade, phone }: {
    phone: boolean
    initialQuery: string
    week?: string
    grade: number
    onGrade: (grade: number) => void
    library: StudentMaterialLibrary
    referenceOnly: boolean
}) {
    const [folder, setFolder] = useState(week ? 'week:' + week : 'all')
    const [query, setQuery] = useState(initialQuery)
    const [kind, setKind] = useState('')
    const [collapsed, setCollapsed] = useState(false)
    const [newestFirst, setNewestFirst] = useState(true)
    const [checked, setChecked] = useState<string[]>([])
    const [preview, setPreview] = useState<StudentFile>()
    const [downloading, setDownloading] = useState<string>()
    const [downloadError, setDownloadError] = useState('')
    const dialog = useRef<HTMLDialogElement>(null)

    const libraryFiles = library.materials.filter(file => !referenceOnly || file.is_reference)
    const availableGrades = libraryGrades(library.grade)
    const { paths } = folderIndex(referenceOnly ? [] : library.folders ?? [])
    const custom = [...paths.values()].filter(path => !grade || path[0].parent === String(grade)).map(path => ({
        ...path[path.length - 1], depth: path.length,
    }))
    function folderName(id: string) {
        const path = paths.get(id)
        if (!path) return standardFolderName(id)
        const name = path[path.length - 1].name
        return !grade && path.length === 1 ? `Khối ${path[0].parent} · ${name}` : name
    }
    const files = libraryFiles.filter(file => !grade || file.grade === grade).map(file => {
        const path = paths.get(library.assignments?.[file.id] ?? '')
        return fileRow(file, path?.map(node => node.id) ?? [])
    })
    const folders = [...new Set(files.flatMap(file => file.folders))]
    const currentFolder = folder === 'unassigned' || folders.includes(folder) || custom.some(node => node.id === folder) ? folder : 'all'
    const heading = referenceOnly ? 'Tài liệu tham khảo' : folderName(currentFolder)
    const inFolder = files.filter(file => currentFolder === 'all' || (currentFolder === 'unassigned'
        ? file.material.teaching_week === null
        : file.folders.includes(currentFolder)))
    const term = searchText(query)
    const visible = inFolder.filter(file => (!kind || file.kind === kind) &&
        searchText([file.name, file.description, ...file.folders.map(folderName)].join(' ')).includes(term))
        .sort((a, b) => (newestFirst ? 1 : -1) * (b.updatedAt.getTime() - a.updatedAt.getTime()))
    const latest = inFolder.length ? Math.max(...inFolder.map(file => file.updatedAt.getTime())) : undefined
    const selected = visible.filter(file => checked.includes(file.id))

    useEffect(() => {
        if (preview) dialog.current?.showModal()
    }, [preview])

    async function download(items: StudentFile[]) {
        if (downloading || items.length === 0) return
        setDownloadError('')
        const failed: string[] = []
        try {
            for (const item of items) {
                setDownloading(item.id)
                try {
                    await downloadStudentMaterial(item.material)
                } catch {
                    failed.push(item.name)
                }
            }
        } finally {
            setDownloading(undefined)
        }
        if (failed.length) setDownloadError('Không tải được ' + failed.join(', ') + '. Em thử lại nhé.')
    }

    const emptyMessage = term || kind ? 'Không tìm thấy tài liệu phù hợp.'
        : library.grade === null ? 'Chưa có kho tài liệu dành cho tài khoản này.' : 'Thư mục này chưa có tài liệu.'

    return (
        <>
            {phone && downloadError && <p className="mb-3 text-[14px] text-[#a5232b]" role="alert">{downloadError}</p>}
            {phone && <StudentPhoneMaterials files={files} visible={visible} folder={currentFolder} folderName={folderName} query={query} kind={kind}
                grade={grade} grades={availableGrades} downloading={downloading} referenceOnly={referenceOnly} empty={emptyMessage}
                onFolder={setFolder} onQuery={setQuery} onKind={setKind} onGrade={onGrade}
                onOpen={id => setPreview(files.find(file => file.id === id))} onDownload={id => void download(files.filter(file => file.id === id))} />}
            <div className={fileBrowser}>
                {!phone && <div className={documentWorkspace} data-collapsed={collapsed}>
                    <DocumentFolders custom={custom} referenceOnly={referenceOnly} grade={grade} grades={availableGrades} onGrade={onGrade}
                        folder={currentFolder} files={files} folderName={folderName}
                        collapsed={collapsed} onToggle={() => setCollapsed(value => !value)}
                        onSelect={id => { setFolder(id); setChecked([]) }} />
                    <section className={fileCard} aria-labelledby="student-materials-title">
                        <header className={fileToolbar}>
                            <div className={fileHeading}>
                                <span className="class-row-icon"><FolderOpen aria-hidden="true" /></span>
                                <div><h2 id="student-materials-title">{heading}</h2><p aria-live="polite">{grade ? 'Khối ' + grade : 'Tất cả khối'} · {inFolder.length} tài liệu{latest !== undefined ? ' · Cập nhật: ' + updatedDate.format(latest) : ''}</p></div>
                            </div>
                            <div className={fileTools}>
                                <label className="class-search"><Search aria-hidden="true" /><input type="search" aria-label="Tìm trong thư mục"
                                    placeholder={currentFolder === 'all' ? 'Tìm tài liệu…' : 'Tìm trong ' + folderName(currentFolder) + '…'} value={query}
                                    onChange={event => { setQuery(event.target.value); setChecked([]) }} /></label>
                                {!referenceOnly && <select className="class-button" aria-label="Loại tài liệu" value={kind}
                                    onChange={event => { setKind(event.target.value); setChecked([]) }}>
                                    <option value="">Mọi loại tài liệu</option>
                                    {Object.entries(kinds).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                                </select>}
                            </div>
                        </header>
                        {downloadError && <p className="text-[#a5232b]" role="alert">{downloadError}</p>}
                        {selected.length > 0 && <div className={fileSelection}>
                            <span role="status">Đã chọn {selected.length} tài liệu</span>
                            <button type="button" className="class-text-button" disabled={!!downloading} onClick={() => void download(selected)}><Download aria-hidden="true" />Tải các tệp đã chọn</button>
                            <button type="button" className="class-text-button" onClick={() => setChecked([])}>Bỏ chọn</button>
                        </div>}
                        <MaterialFilesTable headingId="student-materials-title" files={visible} checked={checked} newestFirst={newestFirst}
                            onChecked={setChecked} onSort={() => setNewestFirst(value => !value)} onPreview={setPreview}
                            onDownload={file => void download([file])} downloading={downloading} />
                        {visible.length === 0 && <p className="class-empty">{emptyMessage}</p>}
                    </section>
                </div>}
                <dialog ref={dialog} className="lesson-dialog" aria-labelledby="student-file-details" onClose={() => setPreview(undefined)}>
                    {preview && <>
                        <DialogHead icon={FileText} title="Thông tin tài liệu" id="student-file-details" closeLabel="Đóng thông tin tài liệu" focusClose
                        note={[kinds[preview.kind], preview.size === undefined ? null : fileSize(preview.size)].filter(Boolean).join(' · ')} />
                        <div className="dialog-body"><section className={fileFields}><h3>{preview.name}</h3><p>{preview.description || 'Chưa có mô tả.'}</p>
                            {preview.folders.length > 0 && <p>{preview.folders.map(folderName).join(' · ')}</p>}
                        </section></div>
                        <footer className="dialog-footer"><button type="button" className={primaryButton} disabled={!!downloading}
                            onClick={() => { dialog.current?.close(); void download([preview]) }}><Download aria-hidden="true" />Tải xuống</button></footer>
                    </>}
                </dialog>
            </div>
        </>
    )
}

export function StudentMaterialsPage({ tab, week, initialQuery = '' }: { tab: StudentMaterialTab; week?: string; initialQuery?: string }) {
    const phone = usePhone()
    const [library, setLibrary] = useState<StudentMaterialLibrary>()
    const [selectedGrade, setSelectedGrade] = useState<number>()
    const grade = selectedGrade !== undefined && ((tab === 'documents' && selectedGrade === 0) || libraryGrades(library?.grade).includes(selectedGrade))
        ? selectedGrade : library?.grade ?? 0
    const live = useLiveRevision(true, 'materials', 'classes')
    const [loadFailed, setLoadFailed] = useState(false)
    const [revision, setRevision] = useState(0)

    useEffect(() => {
        let request: AbortController | undefined
        async function refresh() {
            if (request || document.hidden || !navigator.onLine) return
            const controller = new AbortController()
            request = controller
            try {
                const result = await getStudentMaterials(controller.signal)
                if (!controller.signal.aborted) {
                    setLibrary(result)
                    setLoadFailed(false)
                }
            } catch {
                if (!controller.signal.aborted) setLoadFailed(true)
            } finally {
                request = undefined
            }
        }
        void refresh()
        document.addEventListener('visibilitychange', refresh)
        window.addEventListener('online', refresh)
        const timer = window.setInterval(refresh, 60_000)
        return () => {
            request?.abort()
            document.removeEventListener('visibilitychange', refresh)
            window.removeEventListener('online', refresh)
            window.clearInterval(timer)
        }
    }, [revision, live])

    return (
        <div className={styles.library}>
            <StudentPageBanner compact title="Kho tài liệu" phoneNote={!library ? undefined : grade ? 'Khối ' + grade : 'Tất cả khối'} icon={<Folder aria-hidden="true" />} />
            <MaterialTabs role="student" tab={tab} />
            <div className={'student-material-files ' + workspaceContainer}>
                {loadFailed && <p className="class-card" role="alert">{library ? 'Không cập nhật được kho. Đang hiển thị tài liệu đã tải.' : 'Không tải được kho tài liệu.'}{' '}
                    <RetryButton onClick={() => setRevision(value => value + 1)} />
                </p>}
                {!library && !loadFailed && <p className="class-card" role="status">Đang tải tài liệu…</p>}
                {library && <StudentMaterialFiles key={tab + (phone ? 'phone' : grade) + (week ?? '') + initialQuery} phone={phone} initialQuery={initialQuery}
                    week={tab === 'documents' && selectedGrade === undefined ? week : undefined} grade={grade} onGrade={setSelectedGrade}
                    library={library} referenceOnly={tab === 'reference'} />}
            </div>
        </div>
    )
}
