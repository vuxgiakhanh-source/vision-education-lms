import { primaryButton, secondaryButton } from '../../../../components/buttonClasses'
import { RetryButton } from '../../../../components/RetryButton'
import { confirmDialog } from '../../../../components/confirmDialog'
import { MaterialFileBadge } from '../../../../components/materials/MaterialFileBadge'
import { isAxiosError } from 'axios'
import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowDownUp, ClipboardList, FileText, GraduationCap, Layers, Pencil, Plus, Upload, FilePlus, Tags } from 'lucide-react'
import { useAuthProfile } from '../../../auth/guards/AuthGuard'
import { searchText } from '../../../../lib/text'
import { useLiveRevision } from '../../../../lib/useLiveRevision'
import {
    editCategory,
    loadCategories,
    type PaperCategories,
    loadLibrary,
    previewBankPaper,
    type BankPaper,
} from '../../exams/exam_bank/services/examBankService'
import { startExamDraft } from '../../exams/drafts/startExamDraft'
import { TeacherPaperSettings } from './TeacherPaperSettings'
import { ExamQuestionText } from '../../../../components/exams/ExamQuestionText'
import { loadDocxReviewImage } from '../../../../components/exams/examSourceService'
import { TeacherBankDialog, TeacherBankFilter, TeacherBankSearch } from './TeacherBankLayout'
import b from './teacherBankClasses'

const usageLabels = { exam: 'Thi tập trung', homework: 'Bài tập', practice: 'Luyện tập' } as const
const grades = ['10', '11', '12']
const format = new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
})
const time = new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit',
})
const code = (id: number) => 'DE-' + String(id).padStart(3, '0')

function Preview({ paper }: { paper: BankPaper }) {
    const [view, set] = useState<{ data: Awaited<ReturnType<typeof previewBankPaper>>['data']; url: string } | null>()
    useEffect(() => {
        const controller = new AbortController()
        let url = ''
        previewBankPaper(paper.paper_id, controller.signal).then(
            ({ data, pdf }) => {
                if (controller.signal.aborted) return
                if (pdf) url = URL.createObjectURL(pdf)
                set({ data, url })
            },
            () => {
                if (!controller.signal.aborted) set(null)
            },
        )
        return () => {
            controller.abort()
            if (url) URL.revokeObjectURL(url)
        }
    }, [paper.paper_id])
    const sourceId = view?.data.source_file_id
    const loadImage = useCallback((reference: string, signal: AbortSignal) => sourceId
        ? loadDocxReviewImage(sourceId, reference, signal)
        : Promise.reject(new Error('Đề không có tệp ảnh.')), [sourceId])
    if (!view) return <p>{view === null ? 'Không tải được đề.' : 'Đang mở đề…'}</p>
    if (view.url) return <iframe title={paper.title} src={view.url} />
    return (
        <div className={b.preview}>
            {view.data.sections.map((section, i) => (
                <section key={i}>
                    <h3>{section.title}</h3>
                    {section.questions.map((q) => (
                        <div key={q.id}>
                            <b>Câu {q.number}. </b>
                            {q.content ? (
                                <>
                                    <ExamQuestionText
                                        blocks={q.content.stem}
                                        edit={q.content.edits.stem}
                                        loadImage={loadImage}
                                        lazyImages
                                    />
                                    {Object.entries(q.content.options).map(([key, blocks]) => (
                                        <p key={key}>
                                            {key}.{' '}
                                            <ExamQuestionText
                                                blocks={blocks}
                                                edit={q.content?.edits[key]}
                                                loadImage={loadImage}
                                                lazyImages
                                            />
                                        </p>
                                    ))}
                                </>
                            ) : (
                                'Chưa có nội dung xem trước.'
                            )}
                        </div>
                    ))}
                </section>
            ))}
        </div>
    )
}

export function TeacherPaperBank() {
    const profile = useAuthProfile()
    const router = useRouter()
    const [papers, setPapers] = useState<BankPaper[]>()
    const [failed, fail] = useState(false)
    const [revision, refresh] = useState(0)
    const live = useLiveRevision(Boolean(profile), 'papers', 'exams')
    const [query, search] = useState('')
    const [grade, setGrade] = useState('')
    const [category, setCategory] = useState('')
    const [sort, order] = useState('Mới nhất')
    const [catalog, setCatalog] = useState<PaperCategories>()
    const [managing, manage] = useState(false)
    const [adding, add] = useState(false)
    const [editing, edit] = useState<BankPaper>()
    const [view, preview] = useState<BankPaper>()
    useEffect(() => {
        const c = new AbortController()
        Promise.all([loadLibrary(c.signal), loadCategories(c.signal)]).then(
            ([rows, next]) => {
                if (!c.signal.aborted) {
                    setPapers(rows)
                    setCatalog(next)
                    setCategory(old => old === 'Chưa phân loại' || next.names.includes(old) ? old : '')
                    fail(false)
                }
            },
            () => {
                if (!c.signal.aborted) fail(true)
            },
        )
        return () => c.abort()
    }, [revision, live])
    const categories = catalog?.names ?? []
    const visible = (papers ?? [])
        .filter(
            (p) =>
                (!grade || String(p.labels?.grade) === grade) &&
                (!category || (category === 'Chưa phân loại' ? !p.labels : p.labels?.category === category)) &&
                searchText([p.title, p.paper_id, code(p.paper_id)].join(' ')).includes(searchText(query)),
        )
        .sort((a, z) =>
            sort === 'Tên A–Z'
                ? a.title.localeCompare(z.title, 'vi')
                : sort === 'Mã tăng dần'
                  ? a.paper_id - z.paper_id
                  : z.created_at.localeCompare(a.created_at) || z.paper_id - a.paper_id,
        )
    return (
        <div className={b.bank} data-bank="papers">
            <section className={b.panel}>
                <div className={b.tools}>
                    <TeacherBankSearch placeholder="Tìm theo mã đề, tên đề thi…" query={query} change={search} />
                    <TeacherBankFilter
                        icon={GraduationCap}
                        label="Tất cả khối"
                        value={grade}
                        change={setGrade}
                        options={grades}
                    />
                    <div className={b.folders}>
                        <TeacherBankFilter icon={Layers} label="Loại đề" value={category}
                            change={setCategory} options={[...categories, 'Chưa phân loại']} />
                        <button className={b.outline} type="button" aria-label="Chỉnh sửa loại đề" title="Chỉnh sửa loại đề"
                            disabled={!catalog} onClick={() => manage(true)}><Pencil size={17} /></button>
                    </div>
                    <button className={b.primary} onClick={() => add(true)}>
                        <Plus />
                        Tạo đề mới
                    </button>
                </div>
                <div className={b.heading}>
                    <h2>
                        <ClipboardList />
                        Danh sách đề thi ({visible.length})
                    </h2>
                    <label>
                        <ArrowDownUp />
                        Sắp xếp{' '}
                        <select aria-label="Sắp xếp" value={sort} onChange={(e) => order(e.target.value)}>
                            {['Mới nhất', 'Tên A–Z', 'Mã tăng dần'].map((x) => (
                                <option key={x}>{x}</option>
                            ))}
                        </select>
                    </label>
                </div>
                {failed && <p role="alert">Chưa tải được kho đề. <RetryButton onClick={() => refresh((n) => n + 1)} /></p>}
                {visible.length ? (
                    <div className={b.wrap + ' ' + b.paperWrap}>
                        <table className={b.papers}>
                            <thead>
                                <tr>
                                    <th>Tên đề thi</th>
                                    <th>Khối</th>
                                    <th scope="col" className={b.count}>Số câu</th>
                                    <th>Loại đề</th>
                                    <th scope="col">Đã dùng cho</th>
                                    <th>Ngày tạo</th>
                                    <th aria-label="Thao tác" />
                                </tr>
                            </thead>
                            <tbody>
                                {visible.map((p) => (
                                    <tr key={p.paper_id}>
                                        <td className={b.title}>
                                            <div className={b.paperName}>
                                                {p.source_kind ? (
                                                    <MaterialFileBadge name={'paper.' + p.source_kind} />
                                                ) : (
                                                    <FileText aria-hidden="true" />
                                                )}
                                                <div>
                                                    <button type="button" onClick={() => preview(p)} title={p.title}>
                                                        <strong>{p.title}</strong>
                                                    </button>
                                                    <small>{code(p.paper_id)}</small>
                                                </div>
                                            </div>
                                        </td>
                                        <td>
                                            {p.labels ? (
                                                <span className={b.badge}>Khối {p.labels.grade}</span>
                                            ) : (
                                                <button className={b.chooseGrade} onClick={() => {
                                                    edit(p)
                                                }}>Chọn khối</button>
                                            )}
                                        </td>
                                        <td className={b.count}>{p.question_count} câu</td>
                                        <td>
                                            {p.labels ? (
                                                <div className={b.tags}>
                                                    <span title={p.labels.category}>{p.labels.category}</span>
                                                </div>
                                            ) : (
                                                <span className={b.unassigned}>Chưa phân loại</span>
                                            )}
                                        </td>
                                        <td>
                                            {p.uses?.length ? (
                                                <div className={b.paperUses}>
                                                    {p.uses.map(kind => (
                                                        <span className={b.badge} data-use={kind} key={kind}>
                                                            {usageLabels[kind]}
                                                        </span>
                                                    ))}
                                                </div>
                                            ) : (
                                                <span className={b.unassigned}>Chưa sử dụng</span>
                                            )}
                                        </td>
                                        <td>
                                            <span className={b.date}>
                                                {format.format(new Date(p.created_at))}
                                                {' · '}
                                                {time.format(new Date(p.created_at))}
                                            </span>
                                        </td>
                                        <td>
                                            <div className={b.actions}>
                                                <button type="button" title="Chỉnh sửa đề"
                                                    aria-label={'Chỉnh sửa ' + p.title}
                                                    onClick={() => edit(p)}>
                                                    <Pencil aria-hidden="true" />
                                                </button>
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                ) : (
                    !failed && (
                        <p className={b.empty}>
                            {!papers
                                ? 'Đang tải kho đề…'
                                : papers.length
                                  ? 'Không tìm thấy đề phù hợp.'
                                  : 'Chưa có đề trong kho.'}
                        </p>
                    )
                )}
            </section>
            {view && (
                <TeacherBankDialog title={view.title} close={() => preview(undefined)}>
                    <Preview paper={view} />
                </TeacherBankDialog>
            )}
            {adding && (
                <TeacherBankDialog icon={FilePlus} title="Tạo đề mới" close={() => add(false)}>
                    <button className={b.choice} onClick={() => router.push('/teacher-materials/import')}>
                        <Upload />
                        <div>
                            Tải đề PDF hoặc Word
                            <small>Duyệt và lưu đề vào kho để dùng sau.</small>
                        </div>
                    </button>
                    <button className={b.choice} onClick={() => router.push('/teacher-materials?tab=questions')}>
                        <Layers />
                        <div>
                            Ghép từ Ngân hàng câu hỏi
                            <small>Chọn câu theo thứ tự hoặc lấy ngẫu nhiên theo bộ lọc.</small>
                        </div>
                    </button>
                </TeacherBankDialog>
            )}
            {managing && catalog && <CategoryEditor catalog={catalog}
                close={() => manage(false)} changed={next => { setCatalog(next); refresh(n => n + 1) }} />}
            {editing && (
                <TeacherPaperSettings key={editing.paper_id} paper={editing} categories={categories}
                    close={() => edit(undefined)} onUpdated={() => refresh(n => n + 1)}
                    onAssign={profile ? () => router.push(startExamDraft(profile.id, editing.paper_id)) : undefined} />
            )}
        </div>
    )
}

function CategoryEditor({ catalog, close, changed }: {
    catalog: PaperCategories
    close: () => void
    changed: (next: PaperCategories) => void
}) {
    const [editing, setEditing] = useState<{ name: string; version: number }>()
    const [name, setName] = useState('')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    function select(value?: string) {
        setName(value ?? '')
        setEditing(value ? { name: value, version: catalog.version } : undefined)
        setError('')
    }
    async function save(remove = false) {
        if (busy || (!remove && !name.trim())) return
        setBusy(true)
        try {
            const next = await editCategory(editing?.version ?? catalog.version, editing?.name ?? null, remove ? null : name.trim())
            changed(next)
            select()
        } catch (err) {
            const detail = isAxiosError(err) && err.response?.data?.detail
            setError(typeof detail === 'string' ? detail : 'Không lưu được loại đề. Hãy thử lại.')
        } finally {
            setBusy(false)
        }
    }
    return <TeacherBankDialog icon={Tags} title="Chỉnh sửa loại đề" busy={busy} close={close}>
        <p className="mb-3 text-sm text-slate-600">Đổi tên sẽ cập nhật tất cả đề dùng loại này, kể cả đề của học sinh.</p>
        <form onSubmit={e => { e.preventDefault(); void save() }}>
            <label>{editing ? 'Đổi tên loại đề' : 'Thêm loại đề'}
                <input maxLength={50} disabled={busy} value={name} placeholder="Nhập tên loại đề"
                    onChange={e => setName(e.target.value)} />
            </label>
            <div className="flex flex-wrap gap-2">
                <button className={primaryButton} disabled={busy || !name.trim() || name.trim() === editing?.name}>
                    {editing ? 'Lưu tên' : 'Thêm loại đề'}
                </button>
                {editing && <>
                    <button type="button" disabled={busy} className={secondaryButton} onClick={() => select()}>Hủy</button>
                    <button type="button" disabled={busy} className="ml-auto text-red-700" onClick={async () => {
                        if (await confirmDialog('Xóa loại đề “' + editing.name + '” khỏi danh sách chung?', 'Xóa loại đề')) void save(true)
                    }}>Xóa loại đề</button>
                </>}
            </div>
        </form>
        {error && <p className="mt-2 text-sm text-red-700" role="alert">{error}</p>}
        <div className="mt-3 divide-y divide-blue-100">
            {catalog.names.map(value => <button type="button" key={value} disabled={busy}
                className="flex min-h-11 w-full items-center gap-2 px-2 text-left hover:bg-blue-50"
                aria-label={'Sửa ' + value} onClick={() => select(value)}>
                <span className="min-w-0 flex-1 break-words">{value}</span><Pencil size={16} />
            </button>)}
        </div>
    </TeacherBankDialog>
}
