import { ChartNoAxesColumn, Eye, RefreshCw, Search, X } from 'lucide-react'
import { searchText } from '../../../../../lib/text'
import { Fragment, useState } from 'react'
import { lessonOptions } from '../../components/sessionOptions'
import { formatDayMonth } from '../../../../../lib/date'
import { scoreFormat } from '../../../../../lib/score'
import { useTeacherClassGrades, type ClassGradesProps } from '../useTeacherClassGrades'
import type { ClassGrades, GradeCellStatus } from '../services/classGradesService'
import { rosterIdentities } from '../../../../../components/TeacherRosterIdentity'
import { TeacherScoreForm } from './TeacherScoreForm'
import './TeacherClassGrades.css'

const statusLabel: Record<Exclude<GradeCellStatus, 'scored'>, string> = {
    ungraded: 'Chờ chấm',
    in_progress: 'Đang làm',
    open: 'Chưa làm',
    missing: 'Không nộp',
    not_assigned: '—',
}

export function TeacherClassGrades({ classId, active, title }: ClassGradesProps) {
    const {
        mode, setMode, bySession, month, setMonth, schedule, scheduleFailed, sessionId, setSessionId,
        revision, refresh, sessionRemoved, failed, valid, data, report,
    } = useTeacherClassGrades({ classId, active, title })
    const [query, setQuery] = useState('')
    const [sort, setSort] = useState('')
    const [matrix, setMatrix] = useState(false)
    const [opened, setOpened] = useState<number>()
    const [formActions, setFormActions] = useState<HTMLSpanElement | null>(null)
    const head = () => (
        <div className="class-card-head">
            <div>
                <h2><ChartNoAxesColumn aria-hidden="true" />Bảng điểm học sinh</h2>
                {bySession && scheduleFailed && schedule && <p role="alert">
                    Chưa cập nhật được lịch học. Đang hiển thị lịch lần trước.{' '}
                    <button type="button" className="underline" onClick={refresh}>Thử lại</button>
                </p>}
                {failed && <p role="alert">
                    {data ? 'Chưa cập nhật được bảng điểm. Đang hiển thị dữ liệu lần tải trước.' : 'Không tải được bảng điểm.'}{' '}
                    <button type="button" className="underline" onClick={refresh}>Thử lại</button>
                </p>}
            </div>
            <div className="grades-filters">
                {!bySession && <button className="class-button" type="button"
                    onClick={() => { setMode('session'); setOpened(undefined) }}>Phiếu nhập điểm</button>}
                <select className="grades-scope" aria-label="Phạm vi bảng điểm" value={mode}
                    onChange={event => { setMode(event.target.value); setOpened(undefined) }}>
                    <option value="session">Theo buổi</option>
                    <option value="month">Theo tháng</option>
                    <option value="all">Toàn khóa</option>
                </select>
                {mode === 'month' && <label className="grades-scope grades-month">
                    {month ? 'Tháng ' + month.split('-').reverse().join('/') : 'Chọn tháng'}
                    <input type="month" aria-label="Tháng bảng điểm" min="2000-01" max="2099-12" value={month}
                        onClick={event => event.currentTarget.showPicker?.()} onChange={event => setMonth(event.target.value)} />
                </label>}
                {bySession && <select className="grades-scope" aria-label="Buổi học" value={sessionId}
                    onChange={event => { setSessionId(Number(event.target.value)); setOpened(undefined) }}>
                    {!schedule?.sessions.length && <option value={0}>{schedule ? 'Chưa có buổi học' : 'Chọn buổi học'}</option>}
                    {lessonOptions(schedule?.sessions ?? []).map(row => <option value={row.id} key={row.id}>{row.label}</option>)}
                </select>}
                {data && !failed && <button className="class-button grades-refresh" type="button"
                    title="Làm mới" aria-label="Làm mới bảng điểm" onClick={refresh}>
                    <RefreshCw size={17} aria-hidden="true" />
                </button>}
                {bySession && <span ref={setFormActions} style={{ display: 'contents' }} />}
            </div>
        </div>
    )

    if (bySession && scheduleFailed && !schedule) return <>{head()}<p role="alert">Không tải được lịch học.{' '}
        <button className="underline" onClick={refresh}>Thử lại</button></p></>
    if (bySession && !valid) return <>{head()}<p className="class-empty">{schedule ? 'Lớp chưa có buổi học.' : 'Đang tải lịch học…'}</p></>
    if (!valid) return <>{head()}<p role="alert">Chọn tháng từ 01/2000 đến 12/2099.</p></>
    if (failed && !data) return head()
    if (!data) return <>{head()}<p className="class-empty" role="status">Đang tải bảng điểm…</p></>

    const form = bySession && active && <TeacherScoreForm key={sessionId} sid={sessionId} actions={formActions}
        revision={revision} changed={refresh} sessionRemoved={sessionRemoved} />
    if (!data.students.length) return <>{head()}{form}<p className="class-empty">Lớp chưa có học sinh.</p></>
    const births = new Map(report?.current.students.map(row => [row.id, row.birthDate]))
    const people = data.students.map(row => ({ studentId: row.id, name: row.full_name, birthDate: row.date_of_birth ?? births.get(row.id) }))
    const identity = rosterIdentities(people)
    const term = searchText(query)
    const rows = data.students.map((student, index) => ({
        ...student, person: people[index],
        scores: student.cells.flatMap(cell => cell.score ?? []),
    })).filter(row => searchText(row.full_name + ' HS' + row.id).includes(term))
    if (sort === 'name') rows.sort((a,b) => a.full_name.localeCompare(b.full_name, 'vi'))
    if (sort === 'high' || sort === 'low') rows.sort((a,b) => {
        if (a.average == null || b.average == null) return Number(a.average == null) - Number(b.average == null)
        return sort === 'high' ? b.average - a.average : a.average - b.average
    })
    const score = (n: number | null) => n == null ? '—' : scoreFormat.format(n)
    const cellLabel = (cell: ClassGrades['students'][number]['cells'][number]) =>
        cell.status === 'scored' ? score(cell.score)
            : statusLabel[cell.status] + (cell.score === null ? '' : ' · ' + score(cell.score))

    return (
        <>
            {head()}
            {form}
            <div className="grades-toolbar">
                <label className="class-search"><Search aria-hidden="true" />
                    <input type="search" aria-label="Tìm học sinh trong bảng điểm" placeholder="Tên hoặc mã học sinh"
                        value={query} onChange={e => setQuery(e.target.value)} />
                </label>
                <select className="grades-scope" aria-label="Sắp xếp bảng điểm" value={sort} onChange={e => setSort(e.target.value)}>
                    <option value="">Sắp xếp mặc định</option>
                    <option value="name">Họ tên A–Z</option>
                    <option value="high">Điểm TB cao trước</option>
                    <option value="low">Điểm TB thấp trước</option>
                </select>
                <button className="class-button" type="button" aria-pressed={matrix} onClick={() => setMatrix(!matrix)}>
                    {matrix ? 'Danh sách học sinh' : 'Xem từng bài'}
                </button>
            </div>
            <div className="class-grades-scroll" role="region" aria-label={'Bảng điểm lớp ' + data.name} tabIndex={0}>
                {!rows.length ? <p className="class-empty">Không tìm thấy học sinh phù hợp.</p> : !matrix ?
                    <table className="grade-roster">
                        <thead><tr><th>#</th><th>Học sinh</th><th>Bài tính điểm</th><th>Điểm TB</th>
                            <th>Cao nhất</th><th>Thấp nhất</th><th>Thao tác</th></tr></thead>
                        <tbody>{rows.map((row, index) => {
                            const show = opened === row.id
                            const toggle = () => setOpened(show ? undefined : row.id)
                            return <Fragment key={row.id}>
                                <tr onClick={toggle} data-open={show}>
                                    <td>{index + 1}</td>
                                    <th scope="row">{identity(row.person)}</th>
                                    <td>{row.scores.length}</td>
                                    <td><span className="grade-mean" data-low={row.needs_attention} data-empty={row.average == null}>{score(row.average)}</span></td>
                                    <td>{row.scores.length ? score(Math.max(...row.scores)) : '—'}</td>
                                    <td>{row.scores.length ? score(Math.min(...row.scores)) : '—'}</td>
                                    <td><button type="button" aria-expanded={show} aria-label={(show ? 'Đóng' : 'Xem') + ' điểm ' + row.full_name + ' HS' + row.id}>
                                        {show ? <X size={16} /> : <Eye size={16} />}</button></td>
                                </tr>
                                {show && <tr><td colSpan={7}>
                                    <div className="grade-attempts">
                                        {!row.cells.some(cell => cell.status !== 'not_assigned') && 'Chưa được giao kỳ thi nào.'}
                                        {row.cells.map((cell,i) => cell.status !== 'not_assigned' && <p key={cell.exam_id}>
                                            <span>{formatDayMonth(data.exams[i].opens_at.slice(0,10))} · {data.exams[i].title}</span>
                                            <strong>{cellLabel(cell)}</strong>
                                        </p>)}
                                    </div>
                                </td></tr>}
                            </Fragment>
                        })}</tbody>
                    </table> :
                <table className="class-grades">
                    <thead>
                        <tr>
                            <th scope="col">Học sinh</th>
                            {data.exams.map(exam => (
                                <th scope="col" key={exam.id} title={exam.title}>
                                    <span className="class-grades-exam">{exam.title}</span>
                                    <small>{formatDayMonth(exam.opens_at.slice(0, 10))}</small>
                                </th>
                            ))}
                            <th scope="col">Điểm TB</th>
                        </tr>
                    </thead>
                    <tbody>
                        {rows.map(student => (
                            <tr key={student.id}>
                                <th scope="row">{identity(student.person)}</th>
                                {student.cells.map(cell => (
                                    <td key={cell.exam_id} data-status={cell.status}
                                        data-low={(cell.score !== null && cell.score < 5) || undefined}>
                                        {cellLabel(cell)}
                                    </td>
                                ))}
                                <td className="class-grades-average" data-low={student.needs_attention || undefined}>
                                    {student.average === null ? '—' : scoreFormat.format(student.average)}
                                    {student.needs_attention && <span className="sr-only"> điểm, dưới 5</span>}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>}
            </div>
            {term && <p className="class-meta" role="status">Hiển thị {rows.length}/{data.students.length} học sinh</p>}
        </>
    )
}
