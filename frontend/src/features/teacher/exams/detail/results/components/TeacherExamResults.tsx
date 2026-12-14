import { TeacherLateSubmissions } from './TeacherLateSubmissions'
import { listLateSubmissions } from '../../services/teacherAttemptService'
import { useEffect, useRef, useState } from 'react'
import { BarChart3, Download, ExternalLink, List, Search, TrendingDown, TrendingUp } from 'lucide-react'
import { searchText } from '../../../../../../lib/text'
import { formatDayMonthYear } from '../../../../../../lib/date'
import type { ExamMonitorInfo, ExamMonitorStudent } from '../../../overview/services/publishedExamService'
import { getTeacherExamResultExport, getTeacherExamResults, type TeacherExamResult, type TeacherExamResultExportRow } from '../services/teacherExamResultsService'
import { TeacherExamResultReview } from './TeacherExamResultReview'
import { examScoreNumber } from '../../teacherExamStatus'
import detailStyles from '../../TeacherExamDetails.module.css'
import styles from './TeacherExamResults.module.css'

const metrics = [
    { label: 'Điểm cao nhất', tone: 'high', icon: TrendingUp },
    { label: 'Điểm thấp nhất', tone: 'low', icon: TrendingDown },
    { label: 'Điểm trung bình', tone: 'average', icon: BarChart3 },
] as const

const missingClassLabel = 'Chưa xác định lớp'

function useExamRows<T>(examId: number, revision: number, load: (id: number, signal: AbortSignal) => Promise<T[]>) {
    const [data, setData] = useState<T[] | null>(null)
    const [failed, setFailed] = useState(false)

    useEffect(() => {
        const controller = new AbortController()
        let pending = false
        async function refresh() {
            if (document.hidden || pending || controller.signal.aborted) return
            pending = true
            try {
                const next = await load(examId, controller.signal)
                if (!controller.signal.aborted) {
                    setData(next)
                    setFailed(false)
                }
            } catch {
                if (!controller.signal.aborted) setFailed(true)
            } finally {
                pending = false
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
    }, [examId, revision, load])

    return { data, failed }
}

export function TeacherExamResults({ examId, exam, students, onRefresh }: {
    examId: number
    exam: Pick<ExamMonitorInfo, 'title' | 'opens_at' | 'state'>
    students: ExamMonitorStudent[]
    onRefresh: () => void
}) {
    const hasParticipants = students.length > 0
    const [revision, setRevision] = useState(0)
    const { data: results, failed } = useExamRows(examId, revision, getTeacherExamResults)
    const late = useExamRows(examId, revision, listLateSubmissions)
    const [showHistory, setShowHistory] = useState(false)
    const [selectedClass, setSelectedClass] = useState('')
    const [query, setQuery] = useState('')
    const [exporting, setExporting] = useState(false)
    const [exportError, setExportError] = useState('')
    const [selected, setSelected] = useState<TeacherExamResult | null>(null)
    const dialog = useRef<HTMLDialogElement>(null)

    useEffect(() => {
        if (selected && !dialog.current?.open) dialog.current?.showModal()
    }, [selected])

    const currentRows = results?.filter(row => row.is_current !== false) ?? []
    const rows = showHistory ? results ?? [] : currentRows
    const studentIdsByName = new Map<string, Set<number>>()
    for (const row of rows) {
        const key = searchText(row.full_name.trim())
        const ids = studentIdsByName.get(key) ?? new Set<number>()
        ids.add(row.student_id)
        studentIdsByName.set(key, ids)
    }
    function studentIdentity(row: TeacherExamResult) {
        const ids = studentIdsByName.get(searchText(row.full_name.trim()))
        if (!ids || ids.size < 2) return row.full_name
        const birthDate = row.date_of_birth ? ` · ${formatDayMonthYear(row.date_of_birth)}` : ''
        return `${row.full_name}${birthDate} · Mã HS ${row.student_id}`
    }
    const scored = currentRows.flatMap(row => {
        const score = Number(row.score)
        const scale = Number(row.max_score)
        return row.score != null && Number.isFinite(score) && Number.isFinite(scale) && scale > 0 ? [{ row, score, scale }] : []
    })
    const firstScale = scored[0]?.scale
    const scale = firstScale !== undefined && scored.every(item => item.scale === firstScale) ? firstScale : 10
    const values = new Map(scored.map(item => [item.row.attempt_id, item.score * scale / item.scale]))
    const scores = [...values.values()]
    const highest = Math.max(...scores)
    const lowest = Math.min(...scores)
    const statistics = [highest, lowest, scores.reduce((total, value) => total + value, 0) / scores.length]
    const classes = [...new Set(rows.map(row => row.class_name ?? missingClassLabel))].sort((a, b) => a.localeCompare(b, 'vi', { numeric: true }))
    const term = searchText(query.trim())
    const matchesFilters = (row: TeacherExamResultExportRow) =>
        (!selectedClass || (row.class_name ?? missingClassLabel) === selectedClass) && searchText(row.full_name).includes(term)
    const visible = rows.filter(matchesFilters)
    const canExport = showHistory ? visible.length > 0 : hasParticipants

    async function exportWorkbook() {
        if (exporting || !canExport) return
        setExporting(true)
        setExportError('')
        try {
            const exportRows = showHistory ? visible : (await getTeacherExamResultExport(examId)).filter(matchesFilters)
            if (!exportRows.length) {
                setExportError('Không có học sinh phù hợp để xuất bảng điểm.')
                return
            }
            const { downloadExamResultsWorkbook } = await import('../downloadExamResultsWorkbook')
            await downloadExamResultsWorkbook(exportRows, {
                title: exam.title,
                opensAt: exam.opens_at,
                selectedClass,
                filteredByName: Boolean(term),
            })
        } catch {
            setExportError('Chưa xuất được bảng điểm. Vui lòng thử lại.')
        } finally {
            setExporting(false)
        }
    }

    return (
        <>
            <dl className={styles.resultMetrics} aria-label="Điểm của lượt tính điểm mới nhất">
                {metrics.map(({ label, tone, icon: Icon }, index) => (
                    <div key={tone} className={styles.resultMetric} data-tone={tone}>
                        <span className={styles.metricIcon} aria-hidden="true"><Icon /></span>
                        <div>
                            <dt>{label}</dt>
                            <dd>{scores.length ? `${examScoreNumber.format(statistics[index])}/${examScoreNumber.format(scale)}` : '—'}</dd>
                        </div>
                    </div>
                ))}
            </dl>
            <TeacherLateSubmissions examId={examId} rows={late.failed ? 'failed' : late.data ?? undefined} students={students} cancelled={exam.state === 'cancelled'}
                onRefresh={() => { setRevision(value => value + 1); onRefresh() }} />
            <section className={detailStyles.panel} aria-labelledby="teacher-exam-results-title">
                <div className={styles.resultsToolbar}>
                    <h2 id="teacher-exam-results-title"><List aria-hidden="true" />Bảng điểm</h2>
                    <div className={`${detailStyles.filters} ${styles.resultsFilters}`}>
                        {results?.some(row => row.is_current === false) && (
                            <button className={styles.exportButton} type="button" aria-pressed={showHistory} onClick={() => setShowHistory(value => !value)}>
                                Lịch sử lượt thi
                            </button>
                        )}
                        <button className={styles.exportButton} type="button" onClick={() => void exportWorkbook()} disabled={exporting || !canExport}>
                            <Download size={17} aria-hidden="true" />{exporting ? 'Đang xuất…' : 'Xuất bảng điểm'}
                        </button>
                        <select aria-label="Lọc học sinh theo lớp" value={selectedClass} onChange={event => setSelectedClass(event.target.value)}>
                            <option value="">Tất cả lớp</option>
                            {classes.map(name => <option key={name}>{name}</option>)}
                        </select>
                        <label className={detailStyles.search}>
                            <Search size={18} aria-hidden="true" />
                            <input type="search" aria-label="Tìm học sinh" placeholder="Tìm học sinh…" value={query} onChange={event => setQuery(event.target.value)} />
                        </label>
                    </div>
                </div>
                {failed && <p className={detailStyles.notice} role="status">
                    {results ? 'Chưa cập nhật được bảng điểm.' : 'Chưa tải được bảng điểm.'}{' '}
                    <button type="button" onClick={() => setRevision(value => value + 1)}>Thử lại</button>
                </p>}
                {exportError && <p className={detailStyles.notice} role="alert">{exportError}</p>}
                {!results && !failed && <p className={detailStyles.notice} role="status">Đang tải bảng điểm…</p>}
                {results && !visible.length && <p className={detailStyles.notice} role="status">
                    {rows.length ? 'Không tìm thấy học sinh phù hợp.' : 'Chưa có bài đã nộp.'}
                    {rows.length > 0 && (term || selectedClass) && <> <button type="button" onClick={() => {
                        setQuery('')
                        setSelectedClass('')
                    }}>Xóa bộ lọc</button></>}
                </p>}
                {visible.length > 0 && <div className={detailStyles.tableScroll} tabIndex={0} role="region" aria-label="Bảng kết quả thi">
                    <table className={detailStyles.table}>
                        <thead><tr>{['Học sinh', 'Lớp', 'Lượt làm', 'Giờ nộp', 'Điểm thi', 'Thao tác'].map(label => (
                            <th key={label} scope="col">{label}</th>
                        ))}</tr></thead>
                        <tbody>
                            {visible.map(row => {
                                const identity = studentIdentity(row)
                                const value = values.get(row.attempt_id)
                                const mark = highest > lowest && value === highest ? 'high' : highest > lowest && value === lowest ? 'low' : undefined
                                return (
                                    <tr key={row.attempt_id}>
                                        <th scope="row"><span className={detailStyles.studentName}>
                                            <span className={detailStyles.avatar} aria-hidden="true">{row.full_name.trim().split(/\s+/).at(-1)?.charAt(0).toLocaleUpperCase('vi')}</span>
                                            {identity}
                                        </span></th>
                                        <td>{row.class_name ?? missingClassLabel}</td>
                                        <td>Lượt {row.attempt_no}{row.is_current === false ? ' · Lượt cũ' : ''}</td>
                                        <td>{row.submitted_at?.slice(11, 16) || '—'}</td>
                                        <td>{row.score == null ? 'Chờ chấm' : (
                                            <strong className={styles.resultScore} data-tone={mark}>
                                                {examScoreNumber.format(Number(row.score))}/{examScoreNumber.format(Number(row.max_score))}
                                                {mark && <span>{mark === 'high' ? 'Cao nhất' : 'Thấp nhất'}</span>}
                                            </strong>
                                        )}</td>
                                        <td><button type="button" className={styles.reviewButton} aria-label={`Xem bài của ${identity}, lượt ${row.attempt_no}`}
                                            onClick={() => setSelected(row)}>
                                            <ExternalLink size={16} aria-hidden="true" />Xem bài
                                        </button></td>
                                    </tr>
                                )
                            })}
                        </tbody>
                    </table>
                </div>}
            </section>
            <dialog ref={dialog} className={styles.resultDialog} aria-labelledby="teacher-exam-review-title" onClose={() => setSelected(null)}>
                <header>
                    <h2 id="teacher-exam-review-title">Bài làm của {selected && studentIdentity(selected)}</h2>
                    <form method="dialog"><button className={styles.exportButton}>Đóng</button></form>
                </header>
                {selected && <TeacherExamResultReview key={selected.attempt_id} examId={examId} attemptId={selected.attempt_id} />}
            </dialog>
        </>
    )
}
