'use client'

import { useEffect, useState } from 'react'
import { BookOpen, ChevronDown, ClipboardList, Download, FileText, Folder, Search } from 'lucide-react'
import { EmptyState } from '../../../../components/EmptyState'
import { StudentPageBanner } from '../../../../components/layout/student/StudentPageBanner'
import { formatDayMonth } from '../../../../lib/date'
import { searchText } from '../../../../lib/text'
import { downloadStudentMaterial, getStudentMaterials, type StudentMaterial, type StudentMaterialLibrary } from '../services/studentMaterialService'
import styles from './StudentMaterialsPage.module.css'

const groups = [
    { id: 'lesson', label: 'Bài giảng', icon: BookOpen, color: 'theory' },
    { id: 'exercise', label: 'Bài tập', icon: ClipboardList, color: 'worksheet' },
    { id: 'review', label: 'Ôn tập', icon: FileText, color: 'review' },
    { id: 'summary', label: 'Tóm tắt', icon: FileText, color: 'solutions' },
    { id: 'other', label: 'Tài liệu khác', icon: Folder, color: 'theory' },
] as const

function fileFormat(name: string) {
    return name.slice(name.lastIndexOf('.') + 1).toUpperCase()
}

function materialDetails(file: StudentMaterial) {
    return [
        file.teaching_week === null ? null : 'Buổi ' + file.teaching_week,
        file.topic,
        file.is_reference ? 'Tham khảo' : null,
    ].filter(Boolean).join(' · ')
}

export function StudentMaterialsPage() {
    const [library, setLibrary] = useState<StudentMaterialLibrary>()
    const [loadFailed, setLoadFailed] = useState(false)
    const [revision, setRevision] = useState(0)
    const [query, setQuery] = useState('')
    const [format, setFormat] = useState('')
    const [downloading, setDownloading] = useState<number>()
    const [downloadError, setDownloadError] = useState('')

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
        const timer = window.setInterval(refresh, 10_000)
        return () => {
            request?.abort()
            document.removeEventListener('visibilitychange', refresh)
            window.removeEventListener('online', refresh)
            window.clearInterval(timer)
        }
    }, [revision])

    async function download(file: StudentMaterial) {
        setDownloading(file.id)
        setDownloadError('')
        try {
            await downloadStudentMaterial(file)
        } catch {
            setDownloadError('Không tải được ' + file.name + '. Thử lại hoặc kiểm tra kho tài liệu.')
        } finally {
            setDownloading(undefined)
        }
    }

    const files = library?.materials ?? []
    const formats = [...new Set(files.map(file => fileFormat(file.name)))].sort()
    const selectedFormat = formats.includes(format) ? format : ''
    const term = searchText(query)
    const visibleFiles = files.filter(file => (!selectedFormat || fileFormat(file.name) === selectedFormat)
        && searchText([file.name, file.description, materialDetails(file)].join(' ')).includes(term))

    return (
        <div className={styles.library}>
            <StudentPageBanner compact title="Kho tài liệu" icon={<Folder aria-hidden="true" />} />
            <section className={styles.panel} aria-labelledby="student-materials-title">
                <div className={styles.fileHeader}>
                    <h2 id="student-materials-title"><Folder aria-hidden="true" />{library?.grade ? 'Tài liệu khối ' + library.grade : 'Tài liệu Toán THPT'}</h2>
                    {files.length > 0 && <div className={styles.filters}>
                        <label className={styles.search}>
                            <Search aria-hidden="true" />
                            <input type="search" aria-label="Tìm tài liệu" placeholder="Tìm tài liệu…" value={query}
                                onChange={event => setQuery(event.target.value)} />
                        </label>
                        <label className={styles.format}>
                            <select aria-label="Lọc theo định dạng" value={selectedFormat} onChange={event => setFormat(event.target.value)}>
                                <option value="">Định dạng</option>
                                {formats.map(option => <option key={option}>{option}</option>)}
                            </select>
                            <ChevronDown aria-hidden="true" />
                        </label>
                    </div>}
                </div>

                {loadFailed && <p role="alert">Không tải được kho tài liệu.{' '}
                    <button className="underline" type="button" onClick={() => setRevision(value => value + 1)}>Thử lại</button>
                </p>}
                {downloadError && <p role="alert">{downloadError}</p>}
                {!library && !loadFailed && <p role="status">Đang tải tài liệu…</p>}

                {library && (visibleFiles.length ? (
                    <div className={styles.groups}>
                        {groups.map(({ id, label, icon: Icon, color }) => {
                            const items = visibleFiles.filter(file => file.kind === id)
                            if (!items.length) return null
                            return (
                                <details key={id} data-group={color} className={styles.group} open>
                                    <summary><Icon aria-hidden="true" /><span>{label}</span><small>{items.length} tệp</small><ChevronDown aria-hidden="true" className={styles.chevron} /></summary>
                                    <ul>
                                        {items.map(file => {
                                            const details = materialDetails(file)
                                            return (
                                                <li key={file.id} className={styles.fileRow}>
                                                    <span className={styles.fileBadge} data-format={fileFormat(file.name)}>{fileFormat(file.name)}</span>
                                                    <div className={styles.fileName}>
                                                        <strong>{file.name}</strong>
                                                        {file.description && <span>{file.description}</span>}
                                                        {details && <span>{details}</span>}
                                                    </div>
                                                    <time dateTime={file.updated_at}>{formatDayMonth(file.updated_at.slice(0, 10))}</time>
                                                    <button type="button" disabled={downloading !== undefined} aria-label={'Tải ' + file.name}
                                                        aria-busy={downloading === file.id} onClick={() => void download(file)}>
                                                        <Download aria-hidden="true" />
                                                    </button>
                                                </li>
                                            )
                                        })}
                                    </ul>
                                </details>
                            )
                        })}
                    </div>
                ) : <EmptyState icon={Folder} title={term || selectedFormat ? 'Không tìm thấy tệp phù hợp' : 'Chưa có tài liệu'} />)}
            </section>
        </div>
    )
}
