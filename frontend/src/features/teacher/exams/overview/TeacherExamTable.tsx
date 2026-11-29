'use client'

import { useEffect, useRef, useState } from 'react'
import { ArrowRight, CalendarDays, FileText, Search } from 'lucide-react'
import { formatDayMonthYear, formatLocalTimeRange } from '../../../../lib/date'
import { searchText } from '../../../../lib/text'
import { listPublishedExams, type PublishedExam } from './publishedExamService'
import { TeacherExamParticipants } from './TeacherExamParticipants'

const statuses = [
    { value: '', label: 'Tất cả' },
    { value: 'open', label: 'Đang diễn ra' },
    { value: 'upcoming', label: 'Sắp tới' },
    { value: 'ended', label: 'Đã kết thúc' },
    { value: 'cancelled', label: 'Đã hủy' },
] as const

type ExamRow = {
    id: number
    title: string
    audience: string
    groups: string[]
    date: string
    time: string
    state: PublishedExam['state']
    submitted: number
    total: number
}

const previewExams: ExamRow[] = [
    {
        id: 1,
        title: 'Thi thử THPTQG – Lần 1',
        audience: 'Khối 12',
        groups: ['12A', '12B', '12C'],
        date: '25/11/2026',
        time: '08:00 – 10:00',
        state: 'open',
        submitted: 18,
        total: 80,
    },
    {
        id: 2,
        title: 'Kiểm tra chương Đạo hàm',
        audience: '12A, 12B',
        groups: ['12A', '12B'],
        date: '25/11/2026',
        time: '14:00 – 15:00',
        state: 'open',
        submitted: 11,
        total: 60,
    },
    {
        id: 3,
        title: 'Kiểm tra 1 tiết – Hàm số',
        audience: '11A',
        groups: ['11A'],
        date: '23/11/2026',
        time: '09:30 – 10:15',
        state: 'upcoming',
        submitted: 0,
        total: 40,
    },
    {
        id: 4,
        title: 'Ôn tập giữa kỳ I',
        audience: '10A, 10B',
        groups: ['10A', '10B'],
        date: '20/11/2026',
        time: '07:30 – 08:30',
        state: 'ended',
        submitted: 40,
        total: 40,
    },
]

export function TeacherExamTable({ preview, initialQuery, createdId }: {
    preview: boolean
    initialQuery: string
    createdId: number | null
}) {
    const [selectedStatus, setSelectedStatus] = useState('')
    const [selectedGroup, setSelectedGroup] = useState('')
    const [query, setQuery] = useState(initialQuery)
    const [selectedExam, setSelectedExam] = useState<number | null>(null)
    const [exams, setExams] = useState<PublishedExam[] | null>(null)
    const [failed, setFailed] = useState(false)
    const [reload, setReload] = useState(0)
    const dialog = useRef<HTMLDialogElement>(null)

    useEffect(() => {
        if (preview) return
        const controller = new AbortController()
        let inFlight = false
        async function refresh() {
            if (inFlight || document.visibilityState === 'hidden') return
            inFlight = true
            try {
                const data = await listPublishedExams(controller.signal)
                if (controller.signal.aborted) return
                setExams(data)
                setFailed(false)
            } catch {
                if (!controller.signal.aborted) setFailed(true)
            } finally {
                inFlight = false
            }
        }
        void refresh()
        const interval = window.setInterval(refresh, 15_000)
        document.addEventListener('visibilitychange', refresh)
        return () => {
            controller.abort()
            window.clearInterval(interval)
            document.removeEventListener('visibilitychange', refresh)
        }
    }, [preview, reload])

    const rows = preview ? previewExams : (exams ?? []).map((exam): ExamRow => ({
        id: exam.exam_id,
        title: exam.title,
        audience: exam.class_names.join(', ') || 'Giao riêng',
        groups: exam.class_names,
        date: formatDayMonthYear(exam.opens_at.slice(0, 10)),
        time: formatLocalTimeRange(exam.opens_at, exam.closes_at),
        state: exam.state,
        submitted: exam.submitted_students,
        total: exam.participants,
    }))
    const justCreated = preview ? undefined : rows.find((row) => row.id === createdId)
    const ordered = justCreated ? [justCreated, ...rows.filter((row) => row.id !== justCreated.id)] : rows
    const dialogRow = rows.find((row) => row.id === selectedExam)
    const groups = [...new Set(rows.flatMap((row) => row.groups))].sort()
    const normalizedQuery = searchText(query)
    const matches = ordered.filter(
        (row) =>
            (!selectedGroup || row.groups.includes(selectedGroup) || row.audience === selectedGroup) &&
            searchText(row.title).includes(normalizedQuery),
    )
    const visible = matches.filter((row) => !selectedStatus || row.state === selectedStatus)

    function openDetails(id: number | null) {
        setSelectedExam(id)
        dialog.current?.showModal()
    }

    return (
        <section className="room-panel" aria-labelledby="exam-rooms-title">
            <header className="room-panel-head">
                <h2 id="exam-rooms-title">
                    <CalendarDays size={32} aria-hidden="true" />
                    Danh sách kỳ thi
                </h2>
                <button
                    type="button"
                    className="room-outline room-calendar"
                    onClick={() => openDetails(null)}
                >
                    Xem lịch thi <ArrowRight size={19} aria-hidden="true" />
                </button>
            </header>
            <div className="room-tabs" role="group" aria-label="Trạng thái kỳ thi">
                {statuses.map(({ value, label }) => (
                    <button
                        type="button"
                        key={value}
                        aria-pressed={selectedStatus === value}
                        onClick={() => setSelectedStatus(value)}
                    >
                        {label} ({matches.filter((row) => !value || row.state === value).length})
                    </button>
                ))}
            </div>
            <div className="room-filters">
                <select
                    aria-label="Lọc kỳ thi theo lớp hoặc khối"
                    value={selectedGroup}
                    onChange={(event) => setSelectedGroup(event.target.value)}
                >
                    <option value="">Tất cả lớp</option>
                    {groups.map((group) => (
                        <option key={group}>{group}</option>
                    ))}
                </select>
                <select
                    aria-label="Lọc kỳ thi theo trạng thái"
                    value={selectedStatus}
                    onChange={(event) => setSelectedStatus(event.target.value)}
                >
                    <option value="">Tất cả trạng thái</option>
                    {statuses.slice(1).map(({ value, label }) => (
                        <option key={value} value={value}>
                            {label}
                        </option>
                    ))}
                </select>
                <label className="room-search">
                    <Search size={21} aria-hidden="true" />
                    <input
                        aria-label="Tìm trong danh sách kỳ thi"
                        type="search"
                        placeholder="Tìm theo tên kỳ thi…"
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                    />
                </label>
            </div>
            <div
                className="room-table-wrap"
                tabIndex={0}
                role="region"
                aria-labelledby="exam-rooms-title"
            >
                <table className="room-table">
                    <caption className="sr-only">Danh sách kỳ thi và số học sinh đã nộp</caption>
                    <thead>
                        <tr>
                            {[
                                'Tên kỳ thi',
                                'Lớp/Khối',
                                'Thời gian thi',
                                'Đã nộp bài',
                                'Trạng thái',
                            ].map((label) => (
                                <th scope="col" key={label}>
                                    {label}
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {visible.map((row) => {
                            const percent = row.total ? Math.floor((100 * row.submitted) / row.total) : 0
                            const status = statuses.find((item) => item.value === row.state)?.label
                            return (
                                <tr key={row.id}>
                                    <th scope="row">
                                        <button
                                            type="button"
                                            className="room-row-title"
                                            aria-haspopup="dialog"
                                            onClick={() => openDetails(row.id)}
                                        >
                                            <FileText size={23} aria-hidden="true" />
                                            {row.title}
                                        </button>
                                    </th>
                                    <td>{row.audience}</td>
                                    <td>
                                        <span className="room-time">
                                            <CalendarDays size={20} aria-hidden="true" />
                                            <span>
                                                <span className="room-time-date">{row.date}</span>
                                                <span className="room-time-range">{row.time}</span>
                                            </span>
                                        </span>
                                    </td>
                                    <td>
                                        <div className="room-progress">
                                            <span>
                                                {row.submitted} / {row.total}
                                            </span>
                                            <span className="room-progress-line">
                                                <progress
                                                    value={row.submitted}
                                                    max={row.total || 1}
                                                    aria-label={`Bài đã nộp · ${row.title}`}
                                                />
                                                {percent}%
                                            </span>
                                        </div>
                                    </td>
                                    <td>
                                        <span className="room-status" data-state={row.state}>
                                            {status}
                                        </span>
                                    </td>
                                </tr>
                            )
                        })}
                    </tbody>
                </table>
            </div>
            {!preview && failed && (
                <div className="room-empty">
                    <p role="status">{exams ? 'Chưa cập nhật được danh sách kỳ thi.' : 'Chưa tải được danh sách kỳ thi.'}</p>
                    <button type="button" className="room-outline mt-2" onClick={() => setReload((value) => value + 1)}>
                        Thử lại
                    </button>
                </div>
            )}
            {!preview && exams === null && !failed && <p className="room-empty">Đang tải danh sách kỳ thi…</p>}
            {(preview || exams !== null) && !visible.length && (
                <p className="room-empty">
                    {rows.length
                        ? 'Không tìm thấy kỳ thi phù hợp.'
                        : 'Chưa có dữ liệu kỳ thi để hiển thị.'}
                </p>
            )}
            {preview && <p className="sr-only">Dữ liệu mẫu từ bản thiết kế</p>}
            <dialog ref={dialog} className="room-dialog room-exam-details" aria-labelledby="room-details-title"
                onClose={() => setSelectedExam(null)}>
                <h1 id="room-details-title">{dialogRow?.title ?? 'Lịch thi'}</h1>
                {dialogRow ? (
                    <>
                        <p className="room-details-meta">
                            {dialogRow.audience} · {dialogRow.date}, {dialogRow.time}
                            {preview && ` · ${dialogRow.submitted}/${dialogRow.total} bài đã nộp`}
                        </p>
                        {!preview && <TeacherExamParticipants key={dialogRow.id} examId={dialogRow.id} />}
                    </>
                ) : rows.length ? (
                    <ul className="mt-4 space-y-2">
                        {rows.map((row) => (
                                <li key={row.id}>
                                {row.date}, {row.time} · {row.title}
                            </li>
                        ))}
                    </ul>
                ) : (
                    <p className="mt-4">Chưa có kỳ thi trong lịch.</p>
                )}
                {preview && <p className="room-preview-note">Xem trước bằng dữ liệu mẫu</p>}
                <form method="dialog" className="mt-5">
                    <button className="room-outline">Đóng</button>
                </form>
            </dialog>
        </section>
    )
}
