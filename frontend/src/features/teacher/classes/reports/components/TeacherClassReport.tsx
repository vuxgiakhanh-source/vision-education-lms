import { RetryButton } from '../../../../../components/RetryButton'
import { useLiveRevision } from '../../../../../lib/useLiveRevision'
import { useEffect, useState } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight, Download, FileCheck2, GraduationCap, RefreshCw, TriangleAlert, Trophy, Users } from 'lucide-react'
import { formatCenterDate } from '../../../../../lib/date'
import { scoreFormat } from '../../../../../lib/score'
import { rosterIdentities } from '../../../../../components/TeacherRosterIdentity'
import { downloadClassAttendanceMonth } from '../../attendance/services/teacherAttendanceService'
import { TeacherExportDialog } from './TeacherExportDialog'
import { getReportSummary, type Learner, type ReportSummary } from '../services/reportService'
import { TeacherReportCharts } from './TeacherReportCharts'
import s from './teacherClassReportClasses'

const fmt = (n: number | null) => n == null ? '—' : scoreFormat.format(n)

function rate(rows: Learner[]) {
    const attended = rows.reduce((sum, row) => sum + row.present, 0)
    const total = rows.reduce((sum, row) => sum + row.absent, attended)
    return total ? Math.round(1000 * attended / total) / 10 : null
}

function delta(value: number | null, previous: number | null, unit = '') {
    if (value == null || previous == null) return null
    const diff = Math.round((value - previous) * 100) / 100
    return <small data-change={Math.sign(diff)}>{diff ? (diff > 0 ? '▲ +' : '▼ ') + fmt(diff) + unit : '= Không đổi'}</small>
}

function issues(row: Learner) {
    return [row.score != null && row.score < 5 && 'Điểm TB thấp (' + fmt(row.score) + ')',
        row.absent >= 3 && 'Vắng ' + row.absent + ' buổi', row.missing > 0 && 'Chưa nộp ' + row.missing + ' bài'].filter(Boolean)
}

function Dashboard({ data }: { data: ReportSummary }) {
    const [expanded, setExpanded] = useState('')
    const { students } = data.current
    const previous = data.previous.students
    const prior = new Map(previous.map(row => [row.id, row.score]))
    const identity = rosterIdentities(students.map(row => ({ ...row, studentId: row.id })))
    const ranked = [...students].sort((a,b) => (b.score ?? -1) - (a.score ?? -1) || a.name.localeCompare(b.name, 'vi'))
    const metrics = [
        [Users, 'Tổng số học sinh', students.length, previous.length || null, ''],
        [GraduationCap, 'Tỷ lệ chuyên cần', rate(students), rate(previous), '%'],
        [FileCheck2, 'Điểm trung bình', data.trend[4].score, data.trend[3].score, ' / 10'],
    ] as const

    function studentTable(mode: 'top' | 'alerts') {
        const alerts = mode === 'alerts'
        const top = mode === 'top'
        const rows = alerts ? students.filter(row => issues(row).length) : ranked.filter(row => row.score != null)
        const limited = (top || alerts) && rows.length > 3
        const Icon = alerts ? TriangleAlert : Trophy
        return <section>
            <h3><Icon />{alerts ? 'Học sinh cần chú ý' : 'Học sinh nổi bật'}
                {limited && <button onClick={() => setExpanded(expanded === mode ? '' : mode)}>{expanded === mode ? 'Thu gọn' : 'Xem tất cả ›'}</button>}
            </h3>
            {!rows.length ? <p className={s.empty}>{alerts && students.length ? 'Không có cảnh báo trong tháng.' : 'Chưa có dữ liệu trong tháng.'}</p> :
                <div className={s.scroll}><table>
                    <thead><tr>{top && <th>#</th>}<th>Học sinh</th>
                        {alerts ? <th>Vấn đề</th> : <><th>Điểm TB</th><th>Thay đổi</th></>}
                    </tr></thead>
                    <tbody>{rows.slice(0, limited && expanded !== mode ? 3 : rows.length).map((row, i) => {
                        const last = prior.get(row.id)
                        return <tr key={row.id}>
                            {top && <td><b className={s.rank}>{i+1}</b></td>}
                            <td>{identity({ ...row, studentId: row.id })}</td>
                            {alerts ? <td>{issues(row).map(reason => <mark key={String(reason)}>{reason}</mark>)}</td> :
                                    <><td>{fmt(row.score)}</td><td>{last == null || row.score == null ? '—' : delta(row.score, last)}</td></>}
                        </tr>
                    })}</tbody>
                </table></div>}
        </section>
    }

    return <>
        <div className={s.metrics}>
            {metrics.map(([Icon, label, value, last, unit]) => <article key={label}>
                <Icon /><div><h3>{label}</h3><strong>{fmt(value)}{value != null && unit}</strong>
                    {delta(value, last, unit === '%' ? ' điểm %' : '')}</div>
            </article>)}
        </div>
        <TeacherReportCharts data={data} />
        <div className={s.tables}>{studentTable('top')}{studentTable('alerts')}</div>
    </>
}

export function TeacherClassReport({ classId, title, active }: { classId: number; title: string; active: boolean }) {
    const [month, setMonth] = useState(() => formatCenterDate(new Date()).slice(0,7))
    const [result, setResult] = useState<{ key: string; data: ReportSummary }>()
    const [failed, setFailed] = useState('')
    const [revision, setRevision] = useState(0)
    const live = useLiveRevision(active, 'reports', 'classes')
    const [exporting, setExporting] = useState(false)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const key = classId + ':' + month
    const data = result?.key === key ? result.data : undefined
    const valid = /^20\d\d-(0[1-9]|1[0-2])$/.test(month)
    useEffect(() => {
        if (!active || !valid) return
        const controller = new AbortController()
        getReportSummary(month, classId, controller.signal).then(data => {
            if (!controller.signal.aborted) { setResult({ key, data }); setFailed('') }
        }).catch(() => { if (!controller.signal.aborted) setFailed(key) })
        return () => controller.abort()
    }, [active, classId, month, key, valid, revision, live])

    async function download() {
        setBusy(true)
        setError('')
        try {
            await downloadClassAttendanceMonth(classId, title, month)
        } catch { setError('Không tải được tệp Excel. Vui lòng thử lại.') }
        finally { setBusy(false) }
    }

    function shiftMonth(offset: number) {
        const [year, number] = month.split('-').map(Number)
        setMonth(new Date(Date.UTC(year, number - 1 + offset, 1)).toISOString().slice(0,7))
        setError('')
    }

    return <>
    <div className={s.report}>
        <div className={s.tools}>
            <div className={s.period}>
                <button aria-label="Tháng trước" disabled={!valid || month === '2000-01' || busy} onClick={() => shiftMonth(-1)}><ChevronLeft /></button>
                <label><CalendarDays />{valid ? 'Tháng ' + month.split('-').reverse().join('/') : 'Chọn tháng'}
                    <input aria-label="Tháng báo cáo" type="month" min="2000-01" max="2099-12" value={month} disabled={busy}
                        onClick={e => e.currentTarget.showPicker?.()} onChange={e => { setMonth(e.target.value); setError('') }} />
                </label>
                <button aria-label="Tháng sau" disabled={!valid || month === '2099-12' || busy} onClick={() => shiftMonth(1)}><ChevronRight /></button>
            </div>
            <div>
                <button title="Làm mới" aria-label="Làm mới báo cáo" onClick={() => setRevision(n => n+1)}><RefreshCw /></button>
                <button disabled={busy || !valid} onClick={download}><Download />Excel điểm danh</button>
                <button className={s.download} disabled={busy || !data} onClick={() => setExporting(true)}><Download />Xuất báo cáo</button>
            </div>
        </div>
        {error && <p role="alert">{error}</p>}
        {!valid ? <p role="alert">Chọn tháng từ 01/2000 đến 12/2099.</p> : failed === key ?
            <p role="alert">{data ? 'Chưa cập nhật được báo cáo. Đang hiển thị dữ liệu lần trước.' : 'Không tải được báo cáo.'} <RetryButton onClick={() => setRevision(n => n+1)} /></p> :
            !data && <p role="status">Đang tải báo cáo…</p>}
        {data && <Dashboard key={key} data={data} />}
    </div>
        {exporting && <TeacherExportDialog classId={classId} title={title} month={month} onClose={() => setExporting(false)} />}
    </>
}
