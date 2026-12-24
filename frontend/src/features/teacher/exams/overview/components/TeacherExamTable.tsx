'use client'

import room from '../pages/teacherExamOverviewClasses'
import { useRef, useState } from 'react'
import Link from 'next/link'
import { examKindLabels } from '../../../../../components/exams/examKind'
import { CalendarDays, ClipboardCheck, Clock3, FileText, ListChecks, Search, Users } from 'lucide-react'
import { formatDayMonthYear, formatLocalTimeRange } from '../../../../../lib/date'
import { searchText } from '../../../../../lib/text'
import { examClassLabels } from '../../examClasses'
import { TeacherExamClassFilter, TeacherExamGroups } from './TeacherExamGroups'
import { useTeacherExamList } from '../useTeacherExamList'
import type { ExamRow } from '../types/examRow'
import { previewExams } from '../mock/teacherExamTable.mock'

const statuses = [
    { value: 'open', label: 'Đang diễn ra' },
    { value: 'upcoming', label: 'Sắp tới' },
    { value: 'ended', label: 'Đã kết thúc' },
    { value: 'cancelled', label: 'Đã hủy' },
] as const

export function TeacherExamTable({ preview, initialQuery, createdId }: {
    preview: boolean
    initialQuery: string
    createdId: number | null
}) {
    const { exams, catalog, failed, retry } = useTeacherExamList(preview)
    const [selectedStatus, setSelectedStatus] = useState('')
    const [selectedGroup, setSelectedGroup] = useState('')
    const [query, setQuery] = useState(initialQuery)
    const [selectedExam, setSelectedExam] = useState<number | null>(null)
    const dialog = useRef<HTMLDialogElement>(null)

    const classLabels = examClassLabels((exams ?? []).flatMap(exam => exam.class_ids.map((id, index) => ({
        class_id: id, class_name: exam.class_names[index],
    }))), 'Giao riêng')
    const rows = preview ? previewExams : (exams ?? []).map((exam): ExamRow => ({
        id: exam.exam_id,
        title: exam.homework_week ? `Tuần ${exam.homework_week} · ${exam.title}` : exam.title,
        kind: exam.kind,
        audience: exam.class_names.join(', ') || 'Giao riêng',
        classIds: exam.class_ids,
        groups: exam.class_ids.map(id => classLabels.get(String(id))!),
        date: formatDayMonthYear(exam.opens_at.slice(0, 10)),
        time: exam.kind === 'practice' ? 'Không hạn nộp'
            : exam.homework_mode === 'fixed' ? `Hạn ${exam.closes_at.slice(11, 16)} · ${formatDayMonthYear(exam.closes_at.slice(0, 10))}`
            : exam.kind === 'homework' ? 'Theo lịch từng em'
            : formatLocalTimeRange(exam.opens_at, exam.closes_at),
        durationMinutes: exam.duration_minutes,
        state: exam.state,
        submitted: exam.submitted_students,
        total: exam.participants,
    }))
    const justCreated = preview ? undefined : rows.find((row) => row.id === createdId)
    const ordered = justCreated ? [justCreated, ...rows.filter((row) => row.id !== justCreated.id)] : rows
    const dialogRow = rows.find((row) => row.id === selectedExam)
    const groups = preview ? [...new Set(rows.flatMap(row => row.groups))].sort() : [...classLabels.keys()]
    const normalizedQuery = searchText(query)
    const visible = ordered.filter(
        (row) =>
            (!selectedGroup || (preview ? row.groups.includes(selectedGroup) : row.classIds?.includes(Number(selectedGroup)))) &&
            (!selectedStatus || row.state === selectedStatus) &&
            searchText(row.title).includes(normalizedQuery),
    )

    function openDetails(id: number | null) {
        setSelectedExam(id)
        dialog.current?.showModal()
    }

    return (
        <section className={room.panel} aria-labelledby="exam-rooms-title">
            <header className={room.panelHead}>
                <h2 id="exam-rooms-title">
                    <ListChecks size={22} aria-hidden="true" />
                    Danh sách kỳ thi
                </h2>
                <button
                    type="button"
                    className={[room.outline, room.calendar].join(' ')}
                    onClick={() => openDetails(null)}
                >
                    <CalendarDays size={17} aria-hidden="true" /> Xem lịch thi
                </button>
            </header>
            <div className={room.filters}>
                <TeacherExamClassFilter labels={classLabels} groups={groups} catalog={catalog} value={selectedGroup} onChange={setSelectedGroup} />
                <select
                    aria-label="Lọc kỳ thi theo trạng thái"
                    value={selectedStatus}
                    onChange={(event) => setSelectedStatus(event.target.value)}
                >
                    <option value="">Tất cả trạng thái</option>
                    {statuses.map(({ value, label }) => (
                        <option key={value} value={value}>
                            {label}
                        </option>
                    ))}
                </select>
                <label className={room.search}>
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
                className={room.tableWrap}
                tabIndex={0}
                role="region"
                aria-labelledby="exam-rooms-title"
            >
                <table className={room.table}>
                    <caption className="sr-only">Danh sách kỳ thi và số học sinh đã nộp</caption>
                    <thead>
                        <tr>
                            <th scope="col">Tên kỳ thi</th>
                            {([
                                ['Lớp', Users, 'Lớp/Khối'],
                                ['Thời lượng', Clock3, 'Thời lượng thi'],
                                ['Đã nộp', ClipboardCheck, 'Đã nộp bài'],
                            ] as const).map(([label, Icon, title]) => (
                                <th scope="col" key={label} aria-label={title}>
                                    <span className={room.columnLabel}>
                                        <Icon size={16} aria-hidden="true" />
                                        {label}
                                    </span>
                                </th>
                            ))}
                            <th scope="col">Trạng thái</th>
                        </tr>
                    </thead>
                    <tbody>
                        {visible.map((row) => {
                            const percent = row.total ? Math.min(100, 100 * row.submitted / row.total) : 0
                            const status = statuses.find((item) => item.value === row.state)?.label
                            return (
                                <tr key={row.id}>
                                    <th scope="row">
                                        <div className={room.paperName}>
                                            <FileText size={17} aria-hidden="true" />
                                            {preview ? (
                                                <button type="button" className={room.rowTitle} aria-haspopup="dialog" onClick={() => openDetails(row.id)}>
                                                    {row.title}
                                                </button>
                                            ) : (
                                                <Link className={room.rowTitle} href={`/teacher-exams/${row.id}`}>
                                                    {row.title}
                                                </Link>
                                            )}
                                            <span className="shrink-0 whitespace-nowrap rounded-full bg-blue-50 px-2 py-0.5 text-xs text-blue-800">{examKindLabels[row.kind ?? 'exam']}</span>
                                        </div>
                                    </th>
                                    <td>
                                        <TeacherExamGroups groups={row.groups} title={row.title} catalog={catalog} audience={row.audience} />
                                    </td>
                                    <td><span className={room.duration}><Clock3 size={15} aria-hidden="true" />{row.durationMinutes} phút</span></td>
                                    <td>
                                        <div className={room.progress} title={row.total ? `${Math.floor(percent)}% đã nộp` : 'Chưa có học sinh'}>
                                            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" strokeWidth="3" aria-hidden="true">
                                                <circle cx="12" cy="12" r="10" stroke="#e1eaf7" />
                                                {percent > 0 && <circle cx="12" cy="12" r="10" pathLength="100"
                                                    stroke={percent === 100 ? '#119365' : '#2978e5'}
                                                    strokeDasharray={`${percent} 100`} transform="rotate(-90 12 12)" />}
                                            </svg>
                                            <span>{row.submitted}<span className={room.total}>/{row.total}</span></span>
                                        </div>
                                    </td>
                                    <td>
                                        <span className={room.status} data-state={row.state}>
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
                <div className={room.empty}>
                    <p role="status">{exams ? 'Chưa cập nhật được danh sách kỳ thi.' : 'Chưa tải được danh sách kỳ thi.'}</p>
                    <button type="button" className={[room.outline, "mt-2"].join(' ')} onClick={retry}>
                        Thử lại
                    </button>
                </div>
            )}
            {!preview && exams === null && !failed && <p className={room.empty}>Đang tải danh sách kỳ thi…</p>}
            {(preview || exams !== null) && !visible.length && (
                <p className={room.empty}>
                    {rows.length
                        ? 'Không tìm thấy kỳ thi phù hợp.'
                        : 'Chưa có dữ liệu kỳ thi để hiển thị.'}
                </p>
            )}
            {preview && <p className="sr-only">Dữ liệu mẫu từ bản thiết kế</p>}
            <dialog ref={dialog} className={[room.dialog, room.examDetails].join(' ')} aria-labelledby="room-details-title"
                onClose={() => setSelectedExam(null)}>
                <h1 id="room-details-title">{dialogRow?.title ?? 'Lịch thi'}</h1>
                {dialogRow ? (
                    <>
                        <p className={room.detailsMeta}>
                            {dialogRow.audience} · {dialogRow.date}, {dialogRow.time}
                            {` · ${dialogRow.submitted}/${dialogRow.total} bài đã nộp`}
                        </p>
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
                {preview && <p className={room.previewNote}>Xem trước bằng dữ liệu mẫu</p>}
                <form method="dialog" className="mt-5">
                    <button className={room.outline}>Đóng</button>
                </form>
            </dialog>
        </section>
    )
}
