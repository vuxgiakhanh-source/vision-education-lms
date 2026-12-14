'use client'
import { useState, useRef, type FormEvent } from 'react'
import Link from 'next/link'
import { BookOpen, ClipboardList, Layers } from 'lucide-react'
import { TeacherPaperBank } from '../components/TeacherPaperBank'
import { TeacherQuestionBank } from '../components/TeacherQuestionBank'
import { TeacherMaterialDialog, type MaterialMode } from '../components/TeacherMaterialDialog'
import {
    FileText,
    Folder,
    ChevronRight,
    Search,
    Upload,
    List,
    LayoutGrid,
    Eye,
    Download,
    Share2,
    EllipsisVertical,
    ArrowUpDown,
    ArrowUp,
    ArrowDown,
} from 'lucide-react'
import { searchText } from '../../../../lib/text'
import { useTeacherClassPreview } from '../../classes/components/TeacherClassPreviewProvider'
import { useTeacherMaterialPreview } from '../components/TeacherMaterialPreviewProvider'
import { kinds, download, updatedDate, updatedTime } from '../gradeFiles'
import type { GradeFilePreview } from '../types/gradeFilePreview'
import { TeacherFileBadge } from '../components/TeacherFileBadge'
import s from '../TeacherMaterials.module.css'

const folders = [
    { id: 10, label: 'Khối 10' },
    { id: 11, label: 'Khối 11' },
    { id: 12, label: 'Khối 12' },
    { id: 0, label: 'Tài liệu chung' },
]
type Item = GradeFilePreview & { grade: number }
const columns = { name: 'Tên tài liệu', kind: 'Loại tài liệu', updatedAt: 'Ngày tải lên' }
function itemKey(d: Item) {
    return d.grade + ':' + d.id
}
function Action({ label, icon: Icon, run }: { label: string; icon: typeof Eye; run: () => void }) {
    return (
        <button title={label} aria-label={label} onClick={run}>
            <Icon size={17} />
        </button>
    )
}

const tabs = [
    ['documents', 'Tài liệu giảng dạy', BookOpen],
    ['papers', 'Kho đề thi', ClipboardList],
    ['questions', 'Ngân hàng câu hỏi', Layers],
] as const

export function TeacherMaterialsPage({ tab, initialQuery = '' }: { tab: (typeof tabs)[number][0]; initialQuery?: string }) {
    const { classes } = useTeacherClassPreview()
    const { gradeFiles, updateGradeFiles } = useTeacherMaterialPreview()
    const [grade, setGrade] = useState(-1)
    const [kind, setKind] = useState('')
    const [query, setQuery] = useState(initialQuery)
    const [grid, setGrid] = useState(false)
    const [selected, setSelected] = useState<string[]>([])
    const [sort, setSort] = useState<keyof typeof columns>('updatedAt')
    const [asc, setAsc] = useState(false)
    const [mode, setMode] = useState<MaterialMode>('upload')
    const [item, setItem] = useState<Item>()
    const dialog = useRef<HTMLDialogElement>(null)
    const [notice, setNotice] = useState('')
    const [lastQuery, setLastQuery] = useState(initialQuery)
    if (lastQuery !== initialQuery) {
        setLastQuery(initialQuery)
        setQuery(initialQuery)
        setGrade(-1)
        setKind('')
        setSelected([])
        setNotice('')
    }
    const scope = folders.find((f) => f.id === grade)
    const files = folders.flatMap((f) => (gradeFiles[f.id] ?? []).map((doc) => ({ ...doc, grade: f.id })))
    const rows = files
        .filter(
            (d) =>
                (grade === -1 || grade === d.grade) &&
                (!kind || kind === d.kind) &&
                searchText([d.name, d.description, ...d.folders].join(' ')).includes(searchText(query)),
        )
        .sort(
            (a, b) =>
                (asc ? 1 : -1) *
                (sort === 'updatedAt'
                    ? +a.updatedAt - +b.updatedAt
                    : sort === 'kind'
                      ? kinds[a.kind].localeCompare(kinds[b.kind], 'vi')
                      : a.name.localeCompare(b.name, 'vi', { numeric: true })),
        )
    const chosen = rows.filter((d) => selected.includes(itemKey(d)))
    function reset() {
        setSelected([])
        setNotice('')
    }
    function open(action: MaterialMode, doc?: Item) {
        setMode(action)
        setItem(doc)
        dialog.current?.showModal()
    }
    function submit(e: FormEvent<HTMLFormElement>) {
        e.preventDefault()
        const data = new FormData(e.currentTarget)
        const val = (key: string) => String(data.get(key) ?? '').trim()
        if (mode === 'upload') {
            const target = Number(val('grade'))
            const docs = data.getAll('files').flatMap((file) =>
                file instanceof File && file.name
                    ? [
                          {
                              id: crypto.randomUUID(),
                              name: file.name,
                              file,
                              size: file.size,
                              updatedAt: new Date(),
                              description: val('description'),
                              kind: val('kind'),
                              folders: val('topic') ? ['topic:' + val('topic')] : ['reference'],
                          },
                      ]
                    : [],
            )
            if (!docs.length) return
            updateGradeFiles(target, (old) => [...docs, ...old])
            setGrade(target)
            setKind('')
            setQuery('')
            setSelected([])
            setSort('updatedAt')
            setAsc(false)
            setNotice('Đã thêm ' + docs.length + ' tài liệu vào bản xem thử.')
        } else if (item) {
            const changes =
                mode === 'share'
                    ? { sharedClassIds: data.getAll('class').map(String) }
                    : { name: val('name'), description: val('description'), kind: val('kind') }
            updateGradeFiles(item.grade, (old) => old.map((d) => (d.id === item.id ? { ...d, ...changes } : d)))
            setNotice(mode === 'share' ? 'Đã lưu lựa chọn lớp trong bản xem thử.' : 'Đã cập nhật tài liệu.')
        }
        dialog.current?.close()
    }
    function heading(key: keyof typeof columns) {
        const Icon = key !== sort ? ArrowUpDown : asc ? ArrowUp : ArrowDown
        return (
            <button
                onClick={() => {
                    setSort(key)
                    setAsc(sort === key ? !asc : true)
                }}
            >
                {columns[key]} <Icon size={14} />
            </button>
        )
    }
    return (
        <main className={'teacher-reference-main ' + s.page}>
            <header className={s.banner}>
                <FileText aria-hidden="true" />
                <h1>Tài liệu</h1>
            </header>
            <nav className={s.tabs} aria-label="Kho tài liệu">
                {tabs.map(([key, label, Icon]) => (
                    <Link
                        key={key}
                        scroll={false}
                        aria-current={tab === key ? 'page' : undefined}
                        href={key === 'documents' ? '/teacher-materials' : '/teacher-materials?tab=' + key}
                    >
                        <Icon size={21} aria-hidden="true" />
                        {label}
                    </Link>
                ))}
            </nav>
            {tab === 'papers' && <TeacherPaperBank />}
            <div hidden={tab !== 'questions'}>
                <TeacherQuestionBank />
            </div>
            {tab === 'documents' && (
                <>
                    <section className={s.panel}>
                        <div className={s.bar}>
                            <h2>
                                <Folder />
                                Thư mục
                            </h2>
                            <button className={s.primary} onClick={() => open('upload')}>
                                <Upload size={18} />
                                Tải tài liệu
                            </button>
                        </div>
                        <div className={s.folders}>
                            {folders.map((f) => (
                                <button
                                    key={f.id}
                                    aria-pressed={grade === f.id}
                                    onClick={() => {
                                        setGrade(grade === f.id ? -1 : f.id)
                                        reset()
                                    }}
                                >
                                    <Folder />
                                    <span>
                                        <strong>{f.label}</strong>
                                        {gradeFiles[f.id]?.length ?? 0} tài liệu
                                    </span>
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
                            <h2>
                                <FileText />
                                {scope?.label ?? 'Tất cả tài liệu'} ({rows.length})
                            </h2>
                            <div className={s.switcher}>
                                <button aria-pressed={!grid} onClick={() => setGrid(false)}>
                                    <List size={18} />
                                    Danh sách
                                </button>
                                <button aria-pressed={grid} onClick={() => setGrid(true)}>
                                    <LayoutGrid size={17} />
                                    Lưới
                                </button>
                            </div>
                        </div>
                        <div className={s.tools}>
                            <label>
                                <Search size={19} />
                                <input
                                    type="search"
                                    aria-label="Tìm tài liệu"
                                    placeholder="Tìm kiếm tài liệu..."
                                    value={query}
                                    onChange={(e) => {
                                        setQuery(e.target.value)
                                        reset()
                                    }}
                                />
                            </label>
                            <select
                                aria-label="Khối"
                                value={grade}
                                onChange={(e) => {
                                    setGrade(+e.target.value)
                                    reset()
                                }}
                            >
                                <option value={-1}>Tất cả khối</option>
                                {folders.map((f) => (
                                    <option key={f.id} value={f.id}>
                                        {f.label}
                                    </option>
                                ))}
                            </select>
                            <select
                                aria-label="Loại tài liệu"
                                value={kind}
                                onChange={(e) => {
                                    setKind(e.target.value)
                                    reset()
                                }}
                            >
                                <option value="">Loại tài liệu</option>
                                {Object.entries(kinds).map(([k, v]) => (
                                    <option key={k} value={k}>
                                        {v}
                                    </option>
                                ))}
                            </select>
                        </div>
                        {notice && <p role="status">{notice}</p>}
                        {chosen.length > 0 && (
                            <div className={s.selection}>
                                <button onClick={() => chosen.forEach(download)}>
                                    <Download size={16} />
                                    Tải xuống ({chosen.length})
                                </button>
                                <button onClick={reset}>Bỏ chọn</button>
                            </div>
                        )}
                        <div className={s.scroll}>
                            <div className={grid ? s.cards : s.table}>
                                {!grid && (
                                    <div className={s.head}>
                                        <input
                                            type="checkbox"
                                            aria-label="Chọn tất cả"
                                            disabled={!rows.length}
                                            checked={!!rows.length && chosen.length === rows.length}
                                            onChange={(e) => setSelected(e.target.checked ? rows.map(itemKey) : [])}
                                        />
                                        {heading('name')}
                                        {heading('kind')}
                                        <span>Đã chia sẻ</span>
                                        {heading('updatedAt')}
                                        <span>Thao tác</span>
                                    </div>
                                )}
                                {rows.map((d) => {
                                    const names = classes
                                        .filter((c) => d.sharedClassIds?.includes(c.id))
                                        .map((c) => c.title)
                                    return (
                                        <article key={itemKey(d)} className={s.row}>
                                            <input
                                                type="checkbox"
                                                aria-label={'Chọn ' + d.name}
                                                checked={selected.includes(itemKey(d))}
                                                onChange={(e) =>
                                                    setSelected(
                                                        e.target.checked
                                                            ? [...selected, itemKey(d)]
                                                            : selected.filter((id) => id !== itemKey(d)),
                                                    )
                                                }
                                            />
                                            <button className={s.name} title={d.name} onClick={() => open('view', d)}>
                                                <TeacherFileBadge name={d.name} />
                                                <strong>{d.name}</strong>
                                            </button>
                                            <span className={s.kind} data-kind={d.kind}>
                                                {kinds[d.kind]}
                                            </span>
                                            <div className={s.shared} title={names.join(', ')}>
                                                {names.length ? (
                                                    names.slice(0, 2).map((n) => <span key={n}>{n}</span>)
                                                ) : (
                                                    <span>Chưa chia sẻ</span>
                                                )}
                                                {names.length > 2 && <span>+{names.length - 2}</span>}
                                            </div>
                                            <time>
                                                {updatedDate.format(d.updatedAt)}, {updatedTime.format(d.updatedAt)}
                                            </time>
                                            <div className={s.actions}>
                                                <Action
                                                    label={'Xem ' + d.name}
                                                    icon={Eye}
                                                    run={() => open('view', d)}
                                                />
                                                <Action
                                                    label={d.file ? 'Tải xuống' : 'Tải mô tả mẫu'}
                                                    icon={Download}
                                                    run={() => download(d)}
                                                />
                                                <Action
                                                    label={'Chia sẻ ' + d.name}
                                                    icon={Share2}
                                                    run={() => open('share', d)}
                                                />
                                                <Action
                                                    label={'Chỉnh sửa ' + d.name}
                                                    icon={EllipsisVertical}
                                                    run={() => open('edit', d)}
                                                />
                                            </div>
                                        </article>
                                    )
                                })}
                            </div>
                            {!rows.length && (
                                <p className={s.empty}>
                                    {query || kind
                                        ? 'Không tìm thấy tài liệu phù hợp.'
                                        : 'Thư mục này chưa có tài liệu.'}
                                </p>
                            )}
                        </div>
                    </section>

                    <TeacherMaterialDialog
                        dialog={dialog}
                        mode={mode}
                        item={item}
                        grade={grade}
                        folders={folders}
                        submit={submit}
                    />
                </>
            )}
        </main>
    )
}
