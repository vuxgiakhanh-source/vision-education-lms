'use client'

import { useLiveRevision } from '../../../../lib/useLiveRevision'
import Link from 'next/link'
import { Bookmark, BookOpen, Download, FileText, Folder, FolderOpen, Search, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { StudentPageBanner } from '../../../../components/layout/student/StudentPageBanner'
import { MaterialFilesTable } from '../../../../components/materials/MaterialFilesTable'
import { MaterialFolders } from '../../../../components/materials/MaterialFolders'
import { fileSize, kinds, materialFolders, updatedDate } from '../../../../components/materials/materialFormatting'
import { parseCenterDateTime } from '../../../../lib/date'
import { searchText } from '../../../../lib/text'
import { downloadStudentMaterial, getStudentMaterials, type StudentMaterial, type StudentMaterialLibrary } from '../services/studentMaterialService'
import '../../../../components/materials/MaterialWorkspace.css'
import styles from './StudentMaterialsPage.module.css'

const tabs = [
    ['documents', 'Tài liệu giảng dạy', BookOpen],
    ['reference', 'Tài liệu tham khảo', Bookmark],
] as const

type MaterialTab = (typeof tabs)[number][0]

function folderName(folder: string) {
    if (folder === 'all') return 'Tất cả tài liệu'
    if (folder === 'reference') return 'Tài liệu tham khảo'
    if (folder === 'unassigned') return 'Chưa gắn buổi'
    if (folder.startsWith('week:')) return 'Buổi ' + folder.slice(5)
    return folder.slice(6)
}

function fileRow(material: StudentMaterial) {
    return {
        id: String(material.id), name: material.name, description: material.description,
        kind: material.kind, size: material.size_bytes, updatedAt: new Date(parseCenterDateTime(material.updated_at)),
        folders: materialFolders(material.teaching_week, material.topic, material.is_reference),
        material,
    }
}

type StudentFile = ReturnType<typeof fileRow>

function libraryGrades(current: number | null | undefined) {
    return current == null ? [] : [12, 11, 10].filter(grade => grade <= current)
}

function StudentMaterialFiles({ library, referenceOnly, week, grade, onGrade }: {
    week?: string
    grade: number
    onGrade: (grade: number) => void
    library: StudentMaterialLibrary
    referenceOnly: boolean
}) {
    const [folder, setFolder] = useState(week ? 'week:' + week : 'all')
    const [query, setQuery] = useState('')
    const [kind, setKind] = useState('')
    const [topic, setTopic] = useState('')
    const [newestFirst, setNewestFirst] = useState(true)
    const [checked, setChecked] = useState<string[]>([])
    const [preview, setPreview] = useState<StudentFile>()
    const [downloading, setDownloading] = useState<string>()
    const [downloadError, setDownloadError] = useState('')
    const dialog = useRef<HTMLDialogElement>(null)

    const libraryFiles = library.materials.filter(file => !referenceOnly || file.is_reference)
    const availableGrades = libraryGrades(library.grade)
    const files = libraryFiles.filter(file => !grade || file.grade === grade).map(fileRow)
    const folders = [...new Set(files.flatMap(file => file.folders))]
    const weeks = folders.filter(id => id.startsWith('week:')).map(id => Number(id.slice(5))).sort((a, b) => a - b)
    const topics = folders.filter(id => id.startsWith('topic:')).map(id => id.slice(6)).sort((a, b) => a.localeCompare(b, 'vi'))
    const currentFolder = folder === 'unassigned' || folders.includes(folder) ? folder : 'all'
    const currentTopic = topics.includes(topic) ? topic : ''
    const heading = referenceOnly ? 'Tài liệu tham khảo' : folderName(currentFolder)
    const inFolder = files.filter(file => currentFolder === 'all' || (currentFolder === 'unassigned'
        ? file.material.teaching_week === null
        : file.folders.includes(currentFolder)))
    const term = searchText(query)
    const visible = inFolder.filter(file => (!kind || file.kind === kind) &&
        (!currentTopic || file.material.topic === currentTopic) &&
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

    return (
        <div className="material-file-browser">
            <div className="files-workspace">
                <MaterialFolders grade={grade} active folder={currentFolder} files={files}
                    library={availableGrades.length ? {
                        grades: availableGrades.map(id => ({ id, count: libraryFiles.filter(file => file.grade === id).length })),
                        onSelectGrade: onGrade, referenceOnly, listWeeks: true,
                    } : undefined}
                    weeks={weeks} topics={topics} folderName={id => referenceOnly && id === 'all' ? heading : folderName(id)}
                    referenceOnly={referenceOnly} hideReferenceFolder showUnassigned onSelect={id => { setFolder(id); setChecked([]) }} />
                <section className="class-card files-card" aria-labelledby="student-materials-title">
                    <header className="files-toolbar">
                        <div className="files-heading">
                            <span className="class-row-icon"><FolderOpen aria-hidden="true" /></span>
                            <div><h2 id="student-materials-title">{heading}</h2><p aria-live="polite">{grade ? 'Khối ' + grade : 'Tất cả khối'} · {inFolder.length} tài liệu{latest !== undefined ? ' · Cập nhật: ' + updatedDate.format(latest) : ''}</p></div>
                        </div>
                        <div className="files-tools">
                            <label className="class-search"><Search aria-hidden="true" /><input type="search" aria-label="Tìm trong thư mục"
                                placeholder={currentFolder === 'all' ? 'Tìm tài liệu…' : 'Tìm trong ' + folderName(currentFolder) + '…'} value={query}
                                onChange={event => { setQuery(event.target.value); setChecked([]) }} /></label>
                            {referenceOnly && <select className="class-button" aria-label="Chủ đề" value={currentTopic}
                                onChange={event => { setTopic(event.target.value); setChecked([]) }}>
                                <option value="">Tất cả chủ đề</option>
                                {topics.map(item => <option key={item} value={item}>{item}</option>)}
                            </select>}
                            <select className="class-button" aria-label="Loại tài liệu" value={kind}
                                onChange={event => { setKind(event.target.value); setChecked([]) }}>
                                <option value="">Mọi loại tài liệu</option>
                                {Object.entries(kinds).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                            </select>
                        </div>
                    </header>
                    {downloadError && <p className="files-error" role="alert">{downloadError}</p>}
                    {selected.length > 0 && <div className="files-selection">
                        <span role="status">Đã chọn {selected.length} tài liệu</span>
                        <button type="button" className="class-text-button" disabled={!!downloading} onClick={() => void download(selected)}><Download aria-hidden="true" />Tải các tệp đã chọn</button>
                        <button type="button" className="class-text-button" onClick={() => setChecked([])}>Bỏ chọn</button>
                    </div>}
                    <MaterialFilesTable headingId="student-materials-title" files={visible} checked={checked} newestFirst={newestFirst}
                        onChecked={setChecked} onSort={() => setNewestFirst(value => !value)} onPreview={setPreview}
                        onDownload={file => void download([file])} downloading={downloading} />
                    {visible.length === 0 && <p className="class-empty">{term || kind || currentTopic
                        ? 'Không tìm thấy tài liệu phù hợp.'
                        : library.grade === null ? 'Chưa có kho tài liệu dành cho tài khoản này.' : grade && grade !== library.grade && !files.length ? 'Chưa có tài liệu khối này theo lịch sử lớp của em.' : 'Thư mục này chưa có tài liệu.'}</p>}
                </section>
            </div>
            <dialog ref={dialog} className="lesson-dialog class-files-form-dialog" aria-labelledby="student-file-details" onClose={() => setPreview(undefined)}>
                {preview && <>
                    <header className="dialog-head">
                        <span className="dialog-avatar"><FileText aria-hidden="true" /></span>
                        <div><h2 id="student-file-details">Thông tin tài liệu</h2><p className="class-meta">{[kinds[preview.kind], preview.size === undefined ? null : fileSize(preview.size)].filter(Boolean).join(' · ')}</p></div>
                        <form method="dialog"><button type="submit" className="dialog-close" aria-label="Đóng thông tin tài liệu" autoFocus><X aria-hidden="true" /></button></form>
                    </header>
                    <div className="dialog-body"><section className="files-fields"><h3>{preview.name}</h3><p>{preview.description || 'Chưa có mô tả.'}</p>
                        {preview.folders.length > 0 && <p>{preview.folders.map(folderName).join(' · ')}</p>}
                    </section></div>
                    <footer className="dialog-footer"><button type="button" className="class-button" disabled={!!downloading}
                        onClick={() => { dialog.current?.close(); void download([preview]) }}><Download aria-hidden="true" />Tải xuống</button></footer>
                </>}
            </dialog>
        </div>
    )
}

export function StudentMaterialsPage({ tab, week }: { tab: MaterialTab; week?: string }) {
    const [library, setLibrary] = useState<StudentMaterialLibrary>()
    const [selectedGrade, setSelectedGrade] = useState<number>()
    const grade = selectedGrade !== undefined && (selectedGrade === 0 || libraryGrades(library?.grade).includes(selectedGrade))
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
            <StudentPageBanner compact title="Kho tài liệu" icon={<Folder aria-hidden="true" />} />
            <nav className="materials-tabs" aria-label="Kho tài liệu">
                {tabs.map(([key, label, Icon]) => <Link key={key}
                    href={key === 'documents' ? '/student-materials' : '/student-materials?tab=reference'}
                    aria-current={tab === key ? 'page' : undefined} scroll={false}>
                    <Icon size={21} aria-hidden="true" />{label}
                </Link>)}
            </nav>
            <div className="student-material-files">
                {loadFailed && <p className="class-card" role="alert">{library ? 'Không cập nhật được kho. Đang hiển thị tài liệu đã tải.' : 'Không tải được kho tài liệu.'}{' '}
                    <button className="underline" type="button" onClick={() => setRevision(value => value + 1)}>Thử lại</button>
                </p>}
                {!library && !loadFailed && <p className="class-card" role="status">Đang tải tài liệu…</p>}
                {library && <StudentMaterialFiles key={tab + grade + (week ?? '')}
                    week={grade === library.grade ? week : undefined} grade={grade} onGrade={setSelectedGrade}
                    library={library} referenceOnly={tab === 'reference'} />}
            </div>
        </div>
    )
}
