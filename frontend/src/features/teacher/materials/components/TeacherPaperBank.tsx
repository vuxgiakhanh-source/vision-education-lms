import { MaterialFileBadge } from '../../../../components/materials/MaterialFileBadge'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import {
    ArrowDownUp,
    ClipboardList,
    FileText,
    GraduationCap,
    Layers,
    Pencil,
    Plus,
    Upload,
} from 'lucide-react'
import { useAuthProfile } from '../../../auth/guards/AuthGuard'
import { searchText } from '../../../../lib/text'
import { useLiveRevision } from '../../../../lib/useLiveRevision'
import {
    loadLibrary,
    previewBankPaper,
    type BankPaper,
} from '../../exams/exam_bank/services/examBankService'
import { startExamDraft } from '../../exams/drafts/startExamDraft'
import { TeacherPaperSettings } from './TeacherPaperSettings'
import { TeacherDocxBlocks } from '../../exams/imports/review/docx/components/TeacherDocxBlocks'
import { TeacherBankDialog, TeacherBankFilter, TeacherBankSearch } from './TeacherBankLayout'
import b from './TeacherBank.module.css'

const usageLabels = { exam: 'Thi tập trung', homework: 'Bài tập', practice: 'Luyện tập' } as const
const grades = ['10', '11', '12']
const standard = [
    'Luyện chuyên đề',
    'Kiểm tra thường xuyên',
    'Giữa kỳ I',
    'Cuối kỳ I',
    'Giữa kỳ II',
    'Cuối kỳ II',
    'Thi thử tốt nghiệp THPT',
    'Tổng ôn',
    'Khác',
]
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
                                    <TeacherDocxBlocks
                                        blocks={q.content.stem}
                                        sourceFileId={view.data.source_file_id ?? 0}
                                    />
                                    {Object.entries(q.content.options).map(([key, blocks]) => (
                                        <p key={key}>
                                            {key}.{' '}
                                            <TeacherDocxBlocks
                                                blocks={blocks}
                                                sourceFileId={view.data.source_file_id ?? 0}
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
    const live = useLiveRevision(Boolean(profile), 'papers')
    const [query, search] = useState('')
    const [grade, setGrade] = useState('')
    const [category, setCategory] = useState('')
    const [sort, order] = useState('Mới nhất')
    const [adding, add] = useState(false)
    const [editing, edit] = useState<BankPaper>()
    const [view, preview] = useState<BankPaper>()
    useEffect(() => {
        const c = new AbortController()
        loadLibrary(c.signal).then(
            (rows) => {
                if (!c.signal.aborted) {
                    setPapers(rows)
                    fail(false)
                }
            },
            () => {
                if (!c.signal.aborted) fail(true)
            },
        )
        return () => c.abort()
    }, [revision, live])
    const categories = [
        ...new Set([...standard, ...(papers ?? []).flatMap((p) => (p.labels ? [p.labels.category] : []))]),
    ]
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
                    <TeacherBankFilter
                        icon={Layers}
                        label="Loại đề"
                        value={category}
                        change={setCategory}
                        options={[...categories, 'Chưa phân loại']}
                    />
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
                {failed && <button onClick={() => refresh((n) => n + 1)}>Chưa tải được kho đề. Thử lại</button>}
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
                <TeacherBankDialog title="Tạo đề mới" close={() => add(false)}>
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
            {editing && (
                <TeacherPaperSettings key={editing.paper_id} paper={editing} categories={categories}
                    close={() => edit(undefined)} onUpdated={() => refresh(n => n + 1)}
                    onAssign={profile ? () => router.push(startExamDraft(profile.id, editing.paper_id)) : undefined} />
            )}
        </div>
    )
}
