'use client'

import { useLiveRevision } from '../../../../lib/useLiveRevision'
import { useEffect, useRef, useState } from 'react'
import { TeacherStudentAccount } from '../components/TeacherStudentAccount'
import { TeacherImportDialog } from '../components/TeacherImportDialog'
import { rosterIdentities } from '../../../../components/TeacherRosterIdentity'
import { directory } from '../services/studentDirectoryService'
import { TeacherAddStudentDialog } from '../components/TeacherAddStudentDialog'
import { TeacherStudentProfile } from '../components/TeacherStudentProfile'
import type { StudentPreview } from '../types/studentPreview'
import {
    ChartNoAxesColumn,
    CircleCheck,
    Ellipsis,
    Eye,
    KeyRound,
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
// Vẽ cả trăm hàng một lượt làm trình duyệt đứng khi chuyển tab, nên vẽ từng đợt theo vị trí cuộn.
const ROW_BATCH = 50

function groupKey(row: Row) {
    return row.classroom ? `class:${row.classroom.id}` : `status:${row.group}`
}

export function TeacherStudentsPage({ initialQuery = '', initialAttention = false }: { initialQuery?: string; initialAttention?: boolean }) {
    const { classes } = useTeacherClassPreview()
    const { newStudents } = useTeacherStudentPreview()
    const [adding, setAdding] = useState(false)
    const [notes, setNotes] = useState<Record<string, string>>({})
    const [group, setGroup] = useState('')
    const [status, setStatus] = useState('')
    const [attention, setAttention] = useState(initialAttention)
    const [reason, setReason] = useState('')
    const [query, setQuery] = useState(initialQuery)
    const support = useRef<HTMLDialogElement>(null)
    const [accountId, setAccountId] = useState<number>()
    const scroll = useRef<HTMLDivElement>(null)
    const [visibleRows, setVisibleRows] = useState(ROW_BATCH)
    const [action, setAction] = useState<Action>('Xem hồ sơ')
    const [current, setCurrent] = useState<Row>()
    const [profile, setProfile] = useState<StudentPreview>()
    const [profileStart, setProfileStart] = useState<'history' | 'details' | 'note'>('history')
    const dialog = useRef<HTMLDialogElement>(null)
    const [lastQuery, setLastQuery] = useState(initialQuery)
    if (lastQuery !== initialQuery) {
        setLastQuery(initialQuery)
        setQuery(initialQuery)
        setAttention(false)
        setReason('')
        setGroup('')
        setStatus('')
    }
    const [importing, setImporting] = useState(false)
    const [sample, setSample] = useState(false)
    const [revision, setRevision] = useState(0)
    const live = useLiveRevision(!sample, 'directory', 'classes', 'reports')
    const [saved, setSaved] = useState<Row[] | null>(null)
    const [loadFailed, setLoadFailed] = useState(false)
    useEffect(() => {
        const controller = new AbortController()
        directory(controller.signal).then(data => {
            if (controller.signal.aborted) return
            setSaved(data)
            setLoadFailed(false)
            setProfile(previous => previous?.studentId
                ? data.find(row => row.profile?.studentId === previous.studentId)?.profile
                : previous)
        }).catch(() => {
            if (!controller.signal.aborted) setLoadFailed(true)
        })
        return () => controller.abort()
    }, [revision, live])
    useEffect(() => {
        if (sample) return
        function sync() {
            if (document.visibilityState === 'visible' && navigator.onLine) setRevision(value => value + 1)
        }
        const timer = window.setInterval(sync, 60_000)
        document.addEventListener('visibilitychange', sync)
        window.addEventListener('online', sync)
        return () => {
            window.clearInterval(timer)
            document.removeEventListener('visibilitychange', sync)
            window.removeEventListener('online', sync)
        }
    }, [sample])
    function refresh() {
        reset(false)
        setSample(false)
        setRevision(v => v + 1)
    }
    const rows = sample ? studentRows(classes, newStudents, []) : saved ?? []
    const identity = rosterIdentities(rows, false)
    const groups = new Map(rows.map(row => [groupKey(row), row.classroom ? `${row.group} · Khối ${row.classroom.grade}` : row.group]))
    if (group && !groups.has(group)) setGroup('')
    const alerts = rows.filter((r) => r.alert).length
    const available = sample || saved !== null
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
            sample ? 'Điểm trung bình (toàn khối)' : 'Điểm TB học sinh có điểm',
            scores.length ? average(scores).toFixed(1).replace('.', ',') : '—',
            s.blue,
        ],
        [TriangleAlert, 'Học sinh cần chú ý', alerts, s.amber],
    ] as const
    const term = searchText(query)
    const list = rows.filter(
        (r) =>
            (!attention || r.alert) &&
            (!attention || !reason || (reason === 'score' ? r.scoreWarning :
                reason === 'attendance' ? r.absenceReason : r.scoreWarning && r.absenceReason)) &&
            (!group || groupKey(r) === group) &&
            (!status || (r.studyStatus ?? previewStatus(r)) === status) &&
            (/^hs[0-9]+$/.test(term) ? searchText(r.id) === term :
                searchText(r.name + ' ' + r.id + ' ' + (r.profile?.phone ?? '')).includes(term)),
    )
    function showMoreRows({ scrollTop, clientHeight, scrollHeight }: HTMLDivElement) {
        // Về đầu danh sách, kể cả khi đổi bộ lọc, thì thu lại còn một đợt.
        if (scrollTop <= 0) setVisibleRows(ROW_BATCH)
        else if (scrollHeight - scrollTop - clientHeight < 600) setVisibleRows(Math.min(visibleRows + ROW_BATCH, Math.max(list.length, ROW_BATCH)))
    }
    function reset(watch: boolean) {
        setAttention(watch)
        setReason('')
        setQuery('')
        setGroup('')
        setStatus('')
        scroll.current?.scrollTo(0, 0)
    }
    function open(mode: Action | 'Sửa thông tin', row?: Row) {
        if (mode === 'Sửa thông tin' || mode === 'Xem hồ sơ' || (mode === 'Ghi chú' && row?.profile?.studentId)) {
            if (!row) return
            dialog.current?.close()
            setProfileStart(mode === 'Ghi chú' ? 'note' : mode === 'Sửa thông tin' ? 'details' : 'history')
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
            <dialog className={s.modal} ref={support} aria-labelledby="account-support-title"
                onClose={() => {
                    setAccountId(undefined)
                    support.current?.querySelector('form')?.reset()
                }}>
                <header>
                    <h2 id="account-support-title">Hỗ trợ tài khoản học sinh</h2>
                    <button aria-label="Đóng" onClick={() => support.current?.close()}><X /></button>
                </header>
                <form onSubmit={event => {
                    event.preventDefault()
                    const value = String(new FormData(event.currentTarget).get('code'))
                    setAccountId(Number(value.replace(/^HS/i, '')))
                }}>
                    <label>Mã học sinh
                        <input name="code" required pattern="([Hh][Ss])?0*[1-9][0-9]{0,8}" maxLength={14}
                            placeholder="Ví dụ HS123" onChange={() => setAccountId(undefined)} />
                    </label>
                    <button type="submit">Tra cứu</button>
                </form>
                {accountId && <TeacherStudentAccount key={accountId} studentId={accountId} />}
            </dialog>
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
                                <strong>{available ? value : '—'}</strong>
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
                            Học sinh cần chú ý <b>{available ? alerts : '—'}</b>
                        </button>
                    </div>
                    <div className={s.buttons}>
                        <button onClick={() => support.current?.showModal()}>
                            <KeyRound />
                            Hỗ trợ tài khoản
                        </button>
                        <button onClick={() => setImporting(true)}>
                            <Upload />
                            Nhập danh sách
                        </button>
                        <button onClick={() => setAdding(true)}>
                            <Plus />
                            Thêm học sinh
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
                            {[...groups].map(([key, label]) => (
                                <option key={key} value={key}>{label}</option>
                            ))}
                        </select>
                    </label>
                    {attention && !sample && <label>
                        Lý do
                        <select value={reason} onChange={e => {
                            setReason(e.target.value)
                            scroll.current?.scrollTo(0, 0)
                        }}>
                            <option value="">Tất cả</option>
                            <option value="score">Điểm thấp</option>
                            <option value="attendance">Vắng nhiều</option>
                            <option value="both">Cả hai</option>
                        </select>
                    </label>}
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
                                {(sample ? ['Bình thường', 'Xuất sắc', 'Cần theo dõi', 'Chưa đánh giá']
                                    : ['Đang học', 'Chưa xếp lớp', 'Đã học xong', 'Đã nghỉ học']).map((t) => (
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
                {!sample && loadFailed && <p role="alert" className="p-4">
                    {saved ? 'Không cập nhật được học sinh. Đang hiển thị danh sách đã tải trước đó.' : 'Không tải được học sinh.'}{' '}
                    <button onClick={() => setRevision(value => value + 1)}>Thử lại</button>
                </p>}
                <div className={s.scroll} ref={scroll} role="region" aria-label="Danh sách học sinh" tabIndex={0}
                    onScroll={e => showMoreRows(e.currentTarget)}>
                    <table aria-rowcount={list.length + 1}>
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
                            {list.slice(0, visibleRows).map((r, i) => (
                                <tr
                                    key={r.id}
                                    aria-rowindex={i + 2}
                                    className={s.row}
                                    onClick={e => {
                                        // Nút trong hàng tự xử lý; bôi đen chữ để sao chép thì không mở hồ sơ.
                                        if ((e.target as HTMLElement).closest('button, a, input, select, textarea')) return
                                        if (window.getSelection()?.toString()) return
                                        open('Xem hồ sơ', r)
                                    }}
                                >
                                    <td>{i + 1}</td>
                                    <td>
                                        <button className={s.name} title={r.id} onClick={() => open('Xem hồ sơ', r)}>
                                            <span>{r.name.split(' ').at(-1)?.[0]}</span>
                                            {identity({ name: r.name, studentId: r.profile?.studentId, birthDate: r.birthDate })}
                                        </button>
                                    </td>
                                    <td data-label="Lớp">{r.group}</td>
                                    <td data-label="Chuyên cần">
                                        {r.percent === null ? '—' : <span className={s.rate} data-warning={!!r.absenceReason}>{r.percent}%</span>}
                                        {r.absenceReason && <span className="sr-only">{r.absenceReason}</span>}
                                    </td>
                                    <td data-label="Điểm TB">{r.scoreWarning ? <strong className="text-red-700">{r.score}<span className="sr-only"> điểm trung bình, có 2 bài liên tiếp dưới 7</span></strong> : r.score}</td>
                                    <td>
                                        <TeacherStudentStatus status={r.studyStatus ?? previewStatus(r)} />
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
                {!available && !loadFailed && <p className="p-4">Đang tải danh sách…</p>}
                {available && !list.length && <p className="p-6 text-center">Không tìm thấy học sinh phù hợp.</p>}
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
                        {current.profile?.studentId && <button onClick={() => open('Sửa thông tin', current)}>Sửa thông tin</button>}
                        <button onClick={() => open('Ghi chú', current)}>Ghi chú</button>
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
                {sample && <small>Bản xem thử · Thay đổi chỉ giữ đến khi rời trang. Không tạo tài khoản thật.</small>}
            </dialog>
            {importing && <TeacherImportDialog onClose={() => setImporting(false)} onCreated={refresh} />}
            {adding && <TeacherAddStudentDialog onClose={() => setAdding(false)} onAdded={refresh} />}
            {profile && <TeacherStudentProfile
                profile={profile}
                start={profileStart}
                onRefresh={() => setRevision(value => value + 1)}
                onClose={() => setProfile(undefined)}
                onPhoneChanged={phone => {
                    setProfile(previous => previous && { ...previous, phone })
                    setRevision(value => value + 1)
                }}
            />}
        </main>
    )
}
