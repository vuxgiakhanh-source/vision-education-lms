import './TeacherClassAttendance.css'
import { CalendarDays, ChevronLeft, ChevronRight, FileText, UserRound, Users } from 'lucide-react'
import { useState, type CSSProperties } from 'react'
import { parseCenterDateTime } from '../../../../../lib/date'
import { classAttendancePreview } from '../mock/teacherClassAttendance.mock'
import { additional12aPreviewStudents } from '../../students/mock/teacherClassStudents.mock'
import { TeacherAddAttendanceStudents } from './TeacherAddAttendanceStudents'
import type { AttendanceCandidate, AttendancePreview, AttendanceRow, AttendanceSession, AttendanceStatus } from '../types/attendancePreview'

const statuses = [
    ['present', 'Có mặt', '#39a978'],
    ['absent', 'Vắng', '#ee6674'],
    ['pending', 'Chưa điểm danh', '#c5cee0'],
] as const

function getSessionTimes(session: AttendanceSession) {
    if (session.startsAt && session.endsAt) return [parseCenterDateTime(session.startsAt), parseCenterDateTime(session.endsAt)]
    const date = session.title.slice(-10).split('/').reverse().join('-')
    const [start, end] = session.time.match(/\d{2}:\d{2}/g) ?? []
    return [parseCenterDateTime(`${date}T${start}`), parseCenterDateTime(`${date}T${end}`)]
}

export function TeacherClassAttendance({ classId, added, candidates, previewSource, rosterAvailable = true, opening, requestedSessionId }: {
    classId: string
    added: string[]
    candidates: AttendanceCandidate[]
    previewSource?: AttendancePreview
    rosterAvailable?: boolean
    opening?: { at: number }
    requestedSessionId?: string
}) {
    const source = previewSource ?? classAttendancePreview[classId]
    const [selection, setSelection] = useState<{ id: string; opening?: { at: number } }>()
    const [filter, setFilter] = useState('')
    const [notes, setNotes] = useState<Record<string, string>>({})
    const [changes, setChanges] = useState<Record<string, Partial<AttendanceRow>>>({})
    const [manuallyAdded, setManuallyAdded] = useState<Record<string, AttendanceCandidate[]>>({})
    if (!source) return <p className="class-card class-empty">Chưa có buổi để xem điểm danh.</p>

    const ordered = Object.entries(source.sessions).map(([id, entry]) => {
        const [start, end] = getSessionTimes(entry)
        return { id, start, end }
    }).sort((left, right) => left.start - right.start)
    const ids = ordered.map(entry => entry.id)
    let defaultId = requestedSessionId ?? source.initial
    if (opening && !requestedSessionId) {
        const { at: openedAt } = opening
        const ongoing = ordered.findLast(entry => entry.start <= openedAt && openedAt < entry.end)
        const latestEnded = ordered.filter(entry => entry.end <= openedAt).sort((left, right) => right.end - left.end)[0]
        const next = ordered.find(entry => entry.start > openedAt)
        defaultId = (ongoing ?? latestEnded ?? next)?.id ?? defaultId
    }
    const sessionId = selection && selection.opening === opening ? selection.id : defaultId
    const session = source.sessions[sessionId]
    if (!session) return <p className="class-card class-empty">Chưa có buổi để xem điểm danh.</p>

    function setSessionId(id: string) {
        setSelection({ id, opening })
    }

    const active = ids.indexOf(sessionId)
    const baseline: AttendanceRow[] = [...session.rows]
    const baseNames = new Set(baseline.map(row => row.name))
    if (classId === '12a') {
        for (const student of additional12aPreviewStudents) {
            if (!baseNames.has(student.name)) {
                baseline.push({ name: student.name, from: '', status: 'pending' })
                baseNames.add(student.name)
            }
        }
    }
    if (active >= ids.indexOf(source.initial)) {
        for (const name of added) {
            if (!baseNames.has(name)) {
                baseline.push({ name, from: '', status: 'pending' })
                baseNames.add(name)
            }
        }
    }
    for (const student of manuallyAdded[sessionId] ?? []) {
        if (!baseNames.has(student.name)) {
            baseline.push({ name: student.name, from: `Thêm thủ công từ ${student.className}`, status: 'pending' })
        }
    }
    const participantNames = new Set(baseline.map(row => row.name))
    const eligible = [...new Map(candidates.filter(student => !participantNames.has(student.name)).map(student => [student.name, student])).values()]
    const rows = baseline.map(row => ({ ...row, ...changes[`${sessionId}:${row.name}`] }))
    const shown = rows.filter(row => !filter || row.status === filter)
    const totals = { present: 0, absent: 0, pending: 0 }
    for (const row of rows) totals[row.status]++
    const share = (count: number) => rows.length ? count * 100 / rows.length : 0

    function setStudent(name: string, change: Partial<AttendanceRow>) {
        const key = `${sessionId}:${name}`
        setChanges(current => ({ ...current, [key]: { ...current[key], ...change } }))
    }

    function addToSession(selection: AttendanceCandidate[]) {
        setManuallyAdded(current => {
            const entries = current[sessionId] ?? []
            const existing = new Set([...participantNames, ...entries.map(student => student.name)])
            return { ...current, [sessionId]: [...entries, ...selection.filter(student => !existing.has(student.name))] }
        })
        setFilter('')
    }

    return (
        <div className="attendance-workspace">
            <header className="class-card attendance-toolbar">
                <div className="attendance-heading">
                    <span className="class-row-icon"><CalendarDays aria-hidden="true" /></span>
                    <div><h2>{session.title}</h2><p>{session.time}</p></div>
                </div>
                <div className="attendance-nav" role="group" aria-label="Chuyển buổi điểm danh">
                    <button type="button" aria-label="Buổi trước" disabled={active === 0} onClick={() => setSessionId(ids[active - 1])}><ChevronLeft aria-hidden="true" /></button>
                    <select className="attendance-control" aria-label="Chọn buổi điểm danh" value={sessionId} onChange={event => setSessionId(event.target.value)}>
                        {ids.map(id => <option key={id} value={id}>{source.sessions[id].name}</option>)}
                    </select>
                    <button type="button" aria-label="Buổi sau" disabled={active === ids.length - 1} onClick={() => setSessionId(ids[active + 1])}><ChevronRight aria-hidden="true" /></button>
                </div>
                {rosterAvailable && <select className="attendance-control" aria-label="Lọc học sinh theo trạng thái" value={filter} onChange={event => setFilter(event.target.value)}>
                    <option value="">Tất cả học sinh</option>
                    {statuses.map(([value, title]) => <option value={value} key={value}>{title}</option>)}
                </select>}
            </header>
            {rosterAvailable ? <div className="attendance-grid">
                <section className="class-card attendance-roster">
                    <header className="attendance-roster-heading">
                        <div className="attendance-heading">
                            <span className="class-row-icon"><Users aria-hidden="true" /></span>
                            <div>
                                <h2>Học sinh tham gia buổi này ({rows.length})</h2>
                                <p>Gồm học sinh của lớp, học sinh chuyển ca và học sinh cô thêm vào buổi.</p>
                            </div>
                        </div>
                        <TeacherAddAttendanceStudents key={sessionId} sessionTitle={session.title} candidates={eligible} onAdd={addToSession} />
                    </header>
                    <div className="attendance-table-wrap" tabIndex={0} role="region" aria-label="Danh sách điểm danh">
                        <table hidden={!shown.length}>
                            <thead><tr><th scope="col">Học sinh</th><th scope="col">Trạng thái</th><th scope="col">Ghi chú</th></tr></thead>
                            <tbody>
                                {shown.map(row => (
                                    <tr key={row.name}>
                                        <th scope="row"><div className="attendance-name"><span className="class-row-icon"><UserRound aria-hidden="true" /></span><strong>{row.name}</strong>{row.from && <span className="attendance-tag" data-tone={row.from === 'Cần chú ý' ? 'warning' : undefined}>{row.from}</span>}</div></th>
                                        <td><span className="attendance-mobile-label" aria-hidden="true">Trạng thái</span>
                                            <select className="attendance-status" data-status={row.status} aria-label={`Trạng thái điểm danh của ${row.name}`} value={row.status} onChange={event => setStudent(row.name, { status: event.target.value as AttendanceStatus })}>
                                                {statuses.map(([value, title]) => <option value={value} key={value}>{title}</option>)}
                                            </select>
                                        </td>
                                        <td><span className="attendance-mobile-label" aria-hidden="true">Ghi chú</span>
                                            <input className="attendance-note" aria-label={`Ghi chú cho ${row.name}`} placeholder="Nhập ghi chú…" value={row.note ?? ''} onChange={event => setStudent(row.name, { note: event.target.value })} />
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    {!shown.length && <p className="class-empty">{rows.length ? 'Không có học sinh ở trạng thái này.' : 'Chưa có học sinh tham gia buổi này.'}</p>}
                </section>
                <aside className="class-card attendance-overview" aria-labelledby="class-attendance-summary">
                    <h2 id="class-attendance-summary">Tổng quan buổi học</h2>
                    <div className="attendance-summary">
                        <div className="attendance-ring" aria-hidden="true" style={{ '--attendance-present': `${share(totals.present)}%`, '--attendance-marked': `${share(totals.present + totals.absent)}%` } as CSSProperties}><span><strong>{rows.length}</strong><small>Học sinh</small></span></div>
                        <dl className="attendance-legend" aria-live="polite">
                            {statuses.map(([id, title, color]) => <div key={id} data-attendance-state={id} style={{ '--attendance-key': color } as CSSProperties}><dt>{title}</dt><dd>{totals[id]}</dd><dd>{Math.round(share(totals[id]))}%</dd></div>)}
                        </dl>
                    </div>
                    <div className="attendance-notes">
                        <label htmlFor="class-attendance-note"><FileText aria-hidden="true" />Ghi chú buổi học</label>
                        <textarea id="class-attendance-note" className="attendance-session-note" rows={4} placeholder="Nhập ghi chú chung cho buổi học…" value={notes[sessionId] ?? ''} onChange={event => setNotes(current => ({ ...current, [sessionId]: event.target.value }))} />
                    </div>
                </aside>
            </div> : <p className="class-card class-empty">Danh sách điểm danh của buổi này chưa được kết nối.</p>}
        </div>
    )
}
