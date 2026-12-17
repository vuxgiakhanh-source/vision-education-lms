import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
    ArrowDown, ArrowUp, ArrowUpDown, ChevronRight, Download, EllipsisVertical, Eye, FileText, Folder, LayoutGrid, List, Search,
    Upload,
} from 'lucide-react'
import { searchText } from '../../../../lib/text'
import { kinds, updatedDate, updatedTime } from '../gradeFiles'
import {
    deleteMaterial, downloadMaterial, getGradeMaterials, materialError, saveMaterialDescription, uploadMaterial,
} from '../services/teacherMaterialService'
import type { GradeFilePreview } from '../types/gradeFilePreview'
import s from '../TeacherMaterials.module.css'
import { TeacherFileBadge } from './TeacherFileBadge'
import { TeacherMaterialDialog, type MaterialMode } from './TeacherMaterialDialog'

const grades = [10, 11, 12]
const columns = { name: 'Tên tài liệu', kind: 'Loại tài liệu', updatedAt: 'Cập nhật' }

export type LibraryItem = GradeFilePreview & { grade: number }

export function folderLabel(id: string) {
    if (id === 'reference') return 'Tham khảo'
    return id.startsWith('week:') ? `Buổi ${id.slice(5)}` : id.slice(6)
}

/** Kho tài liệu thật của cả ba khối, cùng dữ liệu với tab Tài liệu trong chi tiết lớp. */
export function TeacherMaterialLibrary({ initialQuery }: { initialQuery: string }) {
    const [files, setFiles] = useState<LibraryItem[]>()
    const [loadFailed, setLoadFailed] = useState(false)
    const [revision, setRevision] = useState(0)
    const [grade, setGrade] = useState(0)
    const [kind, setKind] = useState('')
    const [query, setQuery] = useState(initialQuery)
    const [grid, setGrid] = useState(false)
    const [selected, setSelected] = useState<string[]>([])
    const [sort, setSort] = useState<keyof typeof columns>('updatedAt')
    const [asc, setAsc] = useState(false)
    const [mode, setMode] = useState<MaterialMode>('upload')
    const [item, setItem] = useState<LibraryItem>()
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const [notice, setNotice] = useState('')
    const dialog = useRef<HTMLDialogElement>(null)

    useEffect(() => {
        const controller = new AbortController()
        Promise.all(grades.map(async id => (await getGradeMaterials(id, controller.signal)).map(doc => ({ ...doc, grade: id })))).then(result => {
            if (controller.signal.aborted) return
            setFiles(result.flat())
            setLoadFailed(false)
        }).catch(() => {
            if (!controller.signal.aborted) setLoadFailed(true)
        })
        return () => controller.abort()
    }, [revision])

    const refresh = () => setRevision(value => value + 1)
    const rows = (files ?? [])
        .filter(doc => (!grade || grade === doc.grade) && (!kind || kind === doc.kind) &&
            searchText([doc.name, doc.description, ...doc.folders.map(folderLabel)].join(' ')).includes(searchText(query)))
        .sort((a, b) => (asc ? 1 : -1) * (sort === 'updatedAt' ? +a.updatedAt - +b.updatedAt
            : sort === 'kind' ? kinds[a.kind].localeCompare(kinds[b.kind], 'vi')
                : a.name.localeCompare(b.name, 'vi', { numeric: true })))
    const chosen = rows.filter(doc => selected.includes(doc.id))

    function reset() {
        setSelected([])
        setNotice('')
    }

    function open(action: MaterialMode, doc?: LibraryItem) {
        setMode(action)
        setItem(doc)
        setError('')
        dialog.current?.showModal()
    }

    async function downloadAll(docs: LibraryItem[]) {
        for (const doc of docs) {
            setNotice(`Đang tải ${doc.name}…`)
            try {
                await downloadMaterial(doc)
            } catch {
                setNotice(`Không tải được ${doc.name}. Tải lại trang rồi thử lại.`)
                return
            }
        }
        setNotice('')
    }

    async function upload(data: FormData) {
        const target = Number(data.get('grade'))
        const docs = data.getAll('files').filter((file): file is File => file instanceof File && Boolean(file.name))
        if (!docs.length || !grades.includes(target)) return
        let done = 0
        try {
            for (const file of docs) {
                await uploadMaterial(target, file, {
                    kind: String(data.get('kind')), description: String(data.get('description') ?? ''), week: '',
                    topic: String(data.get('topic') ?? '').trim(), reference: !String(data.get('topic') ?? '').trim(),
                })
                done += 1
            }
        } catch (failure) {
            const reason = materialError(failure, 'Chưa xác nhận được kết quả. Kiểm tra kết nối rồi bấm tải lên lại.')
            setError(`${docs[done].name}: ${reason}${done ? ` Đã thêm ${done}/${docs.length} tệp; bấm lại sẽ không tạo bản trùng.` : ''}`)
            if (done) refresh()
            return
        }
        setGrade(target)
        setKind('')
        setQuery('')
        setSelected([])
        setSort('updatedAt')
        setAsc(false)
        setNotice(`Đã thêm ${docs.length} tài liệu vào Khối ${target}. Học sinh trong khối xem được ngay.`)
        dialog.current?.close()
        refresh()
    }

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (busy) return
        const data = new FormData(event.currentTarget)
        setBusy(true)
        setError('')
        if (mode === 'upload') {
            await upload(data)
        } else if (item) {
            try {
                await saveMaterialDescription(item.id, String(data.get('description') ?? '').trim(), item.description)
                setNotice('Đã lưu mô tả.')
                dialog.current?.close()
                refresh()
            } catch (failure) {
                setError(materialError(failure, 'Chưa lưu được mô tả. Kiểm tra kết nối rồi thử lại.'))
            }
        }
        setBusy(false)
    }

    async function remove(doc: LibraryItem) {
        if (busy) return
        setBusy(true)
        setError('')
        try {
            await deleteMaterial(doc.id)
            setSelected(current => current.filter(id => id !== doc.id))
            setNotice(`Đã xóa ${doc.name}.`)
            dialog.current?.close()
            refresh()
        } catch (failure) {
            setError(materialError(failure, 'Chưa xóa được tài liệu. Kiểm tra kết nối rồi thử lại.'))
        }
        setBusy(false)
    }

    function heading(key: keyof typeof columns) {
        const Icon = key !== sort ? ArrowUpDown : asc ? ArrowUp : ArrowDown
        return (
            <button onClick={() => {
                setSort(key)
                setAsc(sort === key ? !asc : true)
            }}>{columns[key]} <Icon size={14} /></button>
        )
    }

    return (
        <>
            <section className={s.panel}>
                <div className={s.bar}>
                    <h2><Folder />Thư mục</h2>
                    <button className={s.primary} onClick={() => open('upload')}><Upload size={18} />Tải tài liệu</button>
                </div>
                <div className={`${s.folders} ${s.gradeFolders}`}>
                    {grades.map(id => (
                        <button key={id} aria-pressed={grade === id} onClick={() => {
                            setGrade(grade === id ? 0 : id)
                            reset()
                        }}>
                            <Folder />
                            <span><strong>Khối {id}</strong>{files ? files.filter(doc => doc.grade === id).length : '—'} tài liệu</span>
                            <ChevronRight size={18} />
                            <svg aria-hidden="true" viewBox="0 0 160 45" preserveAspectRatio="none">
                                <path fill="currentColor" d="M0 45 Q40 46 76 20 T135 18 Q149 25 160 15V45Z" />
                            </svg>
                        </button>
                    ))}
                </div>
            </section>
            <section className={s.panel}>
                <div className={s.bar}>
                    <h2><FileText />{grade ? `Khối ${grade}` : 'Tất cả tài liệu'} ({files ? rows.length : '—'})</h2>
                    <div className={s.switcher}>
                        <button aria-pressed={!grid} onClick={() => setGrid(false)}><List size={18} />Danh sách</button>
                        <button aria-pressed={grid} onClick={() => setGrid(true)}><LayoutGrid size={17} />Lưới</button>
                    </div>
                </div>
                <div className={s.tools}>
                    <label>
                        <Search size={19} />
                        <input type="search" aria-label="Tìm tài liệu" placeholder="Tìm kiếm tài liệu..." value={query} onChange={event => {
                            setQuery(event.target.value)
                            reset()
                        }} />
                    </label>
                    <select aria-label="Khối" value={grade} onChange={event => {
                        setGrade(Number(event.target.value))
                        reset()
                    }}>
                        <option value={0}>Tất cả khối</option>
                        {grades.map(id => <option key={id} value={id}>Khối {id}</option>)}
                    </select>
                    <select aria-label="Loại tài liệu" value={kind} onChange={event => {
                        setKind(event.target.value)
                        reset()
                    }}>
                        <option value="">Loại tài liệu</option>
                        {Object.entries(kinds).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                    </select>
                </div>
                {notice && <p role="status">{notice}</p>}
                {loadFailed && <p role="alert" className={s.empty}>
                    {files ? 'Không cập nhật được tài liệu. Đang hiển thị danh sách đã tải trước đó.' : 'Không tải được tài liệu.'}{' '}
                    <button className={s.retry} onClick={refresh}>Thử lại</button>
                </p>}
                {chosen.length > 0 && (
                    <div className={s.selection}>
                        <button onClick={() => void downloadAll(chosen)}><Download size={16} />Tải xuống ({chosen.length})</button>
                        <button onClick={reset}>Bỏ chọn</button>
                    </div>
                )}
                <div className={s.scroll}>
                    <div className={grid ? s.cards : s.table}>
                        {!grid && (
                            <div className={s.head}>
                                <input type="checkbox" aria-label="Chọn tất cả" disabled={!rows.length}
                                    checked={rows.length > 0 && chosen.length === rows.length}
                                    onChange={event => setSelected(event.target.checked ? rows.map(doc => doc.id) : [])} />
                                {heading('name')}
                                {heading('kind')}
                                <span>Phân loại</span>
                                {heading('updatedAt')}
                                <span>Thao tác</span>
                            </div>
                        )}
                        {rows.map(doc => {
                            const labels = doc.folders.map(folderLabel)
                            return (
                                <article key={doc.id} className={s.row}>
                                    <input type="checkbox" aria-label={`Chọn ${doc.name}`} checked={selected.includes(doc.id)}
                                        onChange={event => setSelected(current => event.target.checked ? [...current, doc.id] : current.filter(id => id !== doc.id))} />
                                    <button className={s.name} title={doc.name} onClick={() => open('view', doc)}>
                                        <TeacherFileBadge name={doc.name} /><strong>{doc.name}</strong>
                                    </button>
                                    <span className={s.kind} data-kind={doc.kind}>{kinds[doc.kind]}</span>
                                    <div className={s.shared} title={labels.join(', ')}>
                                        {labels.length ? labels.map(label => <span key={label}>{label}</span>) : <span>Chưa phân loại</span>}
                                    </div>
                                    <time>{updatedDate.format(doc.updatedAt)}, {updatedTime.format(doc.updatedAt)}</time>
                                    <div className={s.actions}>
                                        <button title="Xem" aria-label={`Xem ${doc.name}`} onClick={() => open('view', doc)}><Eye size={17} /></button>
                                        <button title="Tải xuống" aria-label={`Tải xuống ${doc.name}`} onClick={() => void downloadAll([doc])}><Download size={17} /></button>
                                        <button title="Sửa hoặc xóa" aria-label={`Sửa hoặc xóa ${doc.name}`} onClick={() => open('edit', doc)}><EllipsisVertical size={17} /></button>
                                    </div>
                                </article>
                            )
                        })}
                    </div>
                    {!files && !loadFailed && <p className={s.empty} role="status">Đang tải tài liệu…</p>}
                    {files && !rows.length && <p className={s.empty}>{query || kind ? 'Không tìm thấy tài liệu phù hợp.' : 'Thư mục này chưa có tài liệu.'}</p>}
                </div>
            </section>
            <TeacherMaterialDialog dialog={dialog} mode={mode} item={item} grade={grade} grades={grades} busy={busy} error={error}
                onSubmit={submit} onDownload={doc => {
                    dialog.current?.close()
                    void downloadAll([doc])
                }} onRemove={remove} />
        </>
    )
}
