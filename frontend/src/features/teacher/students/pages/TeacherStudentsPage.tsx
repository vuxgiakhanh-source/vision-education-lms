'use client'

import { useEffect, useRef, useState } from 'react'
import { TeacherImportDialog } from '../components/TeacherImportDialog'
import { directory } from '../services/studentImportService'
import { TeacherAddStudentDialog } from '../components/TeacherAddStudentDialog'
import { TeacherStudentProfile } from '../components/TeacherStudentProfile'
import type { StudentPreview } from '../types/studentPreview'
import {
    ChartNoAxesColumn,
    CircleCheck,
    Ellipsis,
    Eye,
    MessageSquareMore,
    Plus,
    Search,
    TriangleAlert,
    Upload,
    Users,
    X,
} from 'lucide-react'
import { searchText } from '../../../../lib/text'
import { useTeacherClassPreview } from '../../classes/components/TeacherClassPreviewProvider'
import { useTeacherStudentPreview } from '../components/TeacherStudentPreviewProvider'
import { studentRows, type Row } from '../studentRows'
import { previewStatus, TeacherStudentStatus } from '../components/TeacherStudentStatus'
import s from './TeacherStudentsPage.module.css'

const actions = [
    ['Xem hồ sơ', Eye],
    ['Ghi chú', MessageSquareMore],
    ['Thao tác khác', Ellipsis],
] as const
type Action = (typeof actions)[number][0]

export function TeacherStudentsPage({ initialQuery = '' }: { initialQuery?: string }) {
    const { classes } = useTeacherClassPreview()
    const { newStudents } = useTeacherStudentPreview()
    const [adding, setAdding] = useState(false)
    const [notes, setNotes] = useState<Record<string, string>>({})
    const [group, setGroup] = useState('')
    const [status, setStatus] = useState('')
    const [attention, setAttention] = useState(false)
    const [query, setQuery] = useState(initialQuery)
    const scroll = useRef<HTMLDivElement>(null)
    const [action, setAction] = useState<Action>('Xem hồ sơ')
    const [current, setCurrent] = useState<Row>()
    const [profile, setProfile] = useState<StudentPreview>()
    const dialog = useRef<HTMLDialogElement>(null)
    const [lastQuery, setLastQuery] = useState(initialQuery)
    if (lastQuery !== initialQuery) {
        setLastQuery(initialQuery)
        setQuery(initialQuery)
        setAttention(false)
        setGroup('')
        setStatus('')
    }
    const [importing, setImporting] = useState(false)
    const [sample, setSample] = useState(false)
    const [revision, setRevision] = useState(0)
    const [saved, setSaved] = useState<Row[] | 'failed' | null>(null)
    useEffect(() => {
        const controller = new AbortController()
        directory(controller.signal).then(data => {
            if (!controller.signal.aborted) setSaved(data)
        }).catch(() => {
            if (!controller.signal.aborted) setSaved('failed')
        })
        return () => controller.abort()
    }, [revision])
    function refresh() {
        reset(false)
        setSample(false)
        setSaved(null)
        setRevision(v => v + 1)
    }
    const rows = sample ? studentRows(classes, newStudents, []) : Array.isArray(saved) ? saved : []
    const alerts = rows.filter((r) => r.alert).length
    const rates = rows.flatMap((r) => (r.percent === null ? [] : [r.percent]))
    const scores = rows.map((r) => Number(r.score.replace(',', '.'))).filter(Number.isFinite)
    const average = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length
    const metrics = [
        [Users, 'Tổng số học sinh', rows.length, s.violet],
        [
            CircleCheck,
            'Chuyên cần trung bình',
            rates.length ? Math.round(average(rates)) + '%' : '—',
            s.green,
        ],
        [
            ChartNoAxesColumn,
            'Điểm trung bình (toàn khối)',
            scores.length ? average(scores).toFixed(1).replace('.', ',') : '—',
            s.blue,
        ],
        [TriangleAlert, 'Học sinh cần chú ý', alerts, s.amber],
    ] as const
    const term = searchText(query)
    const list = rows.filter(
        (r) =>
            (!attention || r.alert) &&
            (!group || r.group === group) &&
            (!status || previewStatus(r) === status) &&
            searchText(r.name + ' ' + r.id + ' ' + (r.profile?.phone ?? '')).includes(term),
    )
    function reset(watch: boolean) {
        setAttention(watch)
        setQuery('')
        setGroup('')
        setStatus('')
        scroll.current?.scrollTo(0, 0)
    }
    function open(mode: Action, row?: Row) {
        if (mode === 'Xem hồ sơ' && row) {
            dialog.current?.close()
            setProfile({
                name: row.name,
                meta: row.group,
                present: 'Chưa có dữ liệu',
                percent: 0,
                score: row.score,
                alert: row.alert,
                guardian: 'Chưa cập nhật',
                other: '—',
                records: [],
                ...row.profile,
                note: (notes[row.id] ?? row.note) || 'Chưa có ghi chú',
            })
            return
        }
        setCurrent(row)
        setAction(mode)
        dialog.current?.showModal()
    }
    return (
        <main className={`teacher-reference-main ${s.page}`}>
            <header className={s.banner}>
                <Users size={36} className="rounded-xl bg-white/15 p-1.5" />
                <h1>Học sinh</h1>
            </header>
            <section className={s.metrics} aria-label="Thống kê học sinh">
                {metrics.map(([Icon, label, value, color], i) => {
                    const content = (
                        <>
                            <span>
                                <Icon />
                            </span>
                            <div>
                                {label}
                                <strong>{value}</strong>
                            </div>
                        </>
                    )
                    return i === 0 || i === 3 ? (
                        <button className={color} key={label} onClick={() => reset(i === 3)}>
                            {content}
                        </button>
                    ) : (
                        <div className={color} key={label}>{content}</div>
                    )
                })}
            </section>
            <section className={s.panel}>
                <div className={s.toolbar}>
                    <div className={s.tabs}>
                        <button aria-pressed={!attention} onClick={() => reset(false)}>
                            Danh sách học sinh
                        </button>
                        <button aria-pressed={attention} onClick={() => reset(true)}>
                            Học sinh cần chú ý <b>{alerts}</b>
                        </button>
                    </div>
                    <div className={s.buttons}>
                        <button onClick={() => setImporting(true)}>
                            <Upload />
                            Nhập danh sách
                        </button>
                        <button onClick={() => setAdding(true)}>
                            <Plus />
                            Thêm học sinh (mẫu)
                        </button>
                    </div>
                </div>
                <div className={s.filters}>
                    <label>
                        Lớp
                        <select
                            value={group}
                            onChange={(e) => {
                                setGroup(e.target.value)
                                scroll.current?.scrollTo(0, 0)
                            }}
                        >
                            <option value="">Tất cả lớp</option>
                            {[...new Set(rows.map((r) => r.group))].map((g) => (
                                <option key={g}>{g}</option>
                            ))}
                        </select>
                    </label>
                    {!attention && (
                        <label>
                            Trạng thái
                            <select
                                value={status}
                                onChange={(e) => {
                                    setStatus(e.target.value)
                                    scroll.current?.scrollTo(0, 0)
                                }}
                            >
                                <option value="">Tất cả</option>
                                {['Bình thường', 'Xuất sắc', 'Cần theo dõi', 'Chưa đánh giá'].map((t) => (
                                    <option key={t}>{t}</option>
                                ))}
                            </select>
                        </label>
                    )}
                    <label>
                        <Search size={18} />
                        <input
                            type="search"
                            aria-label="Tìm học sinh"
                            placeholder="Tìm kiếm theo tên, mã học sinh..."
                            value={query}
                            onChange={(e) => {
                                setQuery(e.target.value)
                                scroll.current?.scrollTo(0, 0)
                            }}
                        />
                    </label>
                    <button className="text-sm text-blue-700" onClick={() => { reset(false); setSample(!sample) }}>
                        {sample ? 'Đang xem mẫu · Về dữ liệu thật' : 'Xem dữ liệu mẫu'}
                    </button>
                </div>
                <div className={s.scroll} ref={scroll} role="region" aria-label="Danh sách học sinh" tabIndex={0}>
                    <table>
                        <thead>
                            <tr>
                                {[
                                    '#',
                                    'Học sinh',
                                    'Lớp',
                                    'Chuyên cần',
                                    'Điểm trung bình',
                                    'Tình trạng',
                                    'Thao tác',
                                ].map((t) => (
                                    <th key={t}>{t}</th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {list.map((r, i) => (
                                <tr key={r.id}>
                                    <td>{i + 1}</td>
                                    <td>
                                        <button className={s.name} title={r.id} onClick={() => open('Xem hồ sơ', r)}>
                                            <span>{r.name.split(' ').at(-1)?.[0]}</span>
                                            {r.name}
                                        </button>
                                    </td>
                                    <td>{r.group}</td>
                                    <td>{r.percent === null ? '—' : <span className={s.rate}>{r.percent}%</span>}</td>
                                    <td>{r.score}</td>
                                    <td>
                                        <TeacherStudentStatus status={previewStatus(r)} />
                                    </td>
                                    <td>
                                        <div className={s.actions}>
                                            {actions.map(([label, Icon]) => (
                                                <button
                                                    key={label}
                                                    title={label}
                                                    aria-label={label + ' ' + r.name}
                                                    onClick={() => open(label, r)}
                                                >
                                                    <Icon />
                                                </button>
                                            ))}
                                        </div>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
                {!sample && saved === 'failed' ? <p role="alert" className="p-4">Không tải được học sinh. <button onClick={refresh}>Thử lại</button></p>
                    : !sample && !saved ? <p className="p-4">Đang tải danh sách…</p>
                    : !list.length && <p className="p-6 text-center">Không tìm thấy học sinh phù hợp.</p>}
                <footer aria-live="polite">
                    Hiển thị {list.length} trong {rows.length} học sinh
                </footer>
            </section>
            <dialog ref={dialog} className={s.modal} aria-label={action}>
                <header>
                    <strong>{action}</strong>
                    <button aria-label="Đóng" onClick={() => dialog.current?.close()}>
                        <X />
                    </button>
                </header>
                {current && (
                    <>
                        <h2>{current.name}</h2>
                        <p>
                            {current.id} · {current.group}
                        </p>
                    </>
                )}
                {action === 'Thao tác khác' && current && (
                    <div className={s.buttons}>
                        <button onClick={() => open('Xem hồ sơ', current)}>Xem hồ sơ</button>
                        <button onClick={() => setAction('Ghi chú')}>Ghi chú</button>
                    </div>
                )}
                {action === 'Ghi chú' && current && (
                    <form
                        key={current.id}
                        onSubmit={(e) => {
                            e.preventDefault()
                            setNotes({
                                ...notes,
                                [current.id]: String(new FormData(e.currentTarget).get('note')).trim(),
                            })
                            dialog.current?.close()
                        }}
                    >
                        <textarea name="note" aria-label="Ghi chú" defaultValue={notes[current.id] ?? current.note} />
                        <button>Lưu ghi chú</button>
                    </form>
                )}
                <small>Bản xem thử · Thay đổi chỉ giữ đến khi rời trang. Không tạo tài khoản thật.</small>
            </dialog>
            {importing && <TeacherImportDialog onClose={() => setImporting(false)} onCreated={refresh} />}
            {adding && <TeacherAddStudentDialog onClose={() => setAdding(false)} onAdded={() => { setSample(true); reset(false) }} />}
            {profile && <TeacherStudentProfile profile={profile} onClose={() => setProfile(undefined)} />}
        </main>
    )
}
