import { DialogHead } from '../../../../../../components/DialogHead'
import { RetryButton } from '../../../../../../components/RetryButton'
import { examClassKey } from '../../../examClasses'
import { useTeacherExamResults } from '../useTeacherExamResults'
import type { TeacherExamResult } from '../services/teacherExamResultsService'
import { TeacherLateSubmissions } from './TeacherLateSubmissions'
import { useEffect, useRef, useState } from 'react'
import { BarChart3, Download, ExternalLink, List, Search, TrendingDown, TrendingUp, ClipboardList } from 'lucide-react'
import type { ExamMonitorInfo, ExamMonitorStudent } from '../../../overview/services/publishedExamService'
import { TeacherExamResultReview } from './TeacherExamResultReview'
import { examScoreNumber } from '../../teacherExamStatus'
import detailStyles from '../../teacherExamDetailsClasses'
import styles from './teacherExamResultsClasses'

const metrics = [
    { label: 'Điểm cao nhất', tone: 'high', icon: TrendingUp },
    { label: 'Điểm thấp nhất', tone: 'low', icon: TrendingDown },
    { label: 'Điểm trung bình', tone: 'average', icon: BarChart3 },
] as const

export function TeacherExamResults({ examId, exam, students, onRefresh }: {
    examId: number
    exam: Pick<ExamMonitorInfo, 'title' | 'opens_at' | 'state'>
    students: ExamMonitorStudent[]
    onRefresh: () => void
}) {
    const {
        results, failed, late, refresh, showHistory, setShowHistory, selectedClass, setSelectedClass,
        query, setQuery, classes, term, rows, visible, studentIdentity, values, highest, lowest, scale,
        statistics, hasScores, exporting, exportError, canExport, exportWorkbook,
    } = useTeacherExamResults(examId, exam, students)
    const [selected, setSelected] = useState<TeacherExamResult | null>(null)
    const dialog = useRef<HTMLDialogElement>(null)

    useEffect(() => {
        if (selected && !dialog.current?.open) dialog.current?.showModal()
    }, [selected])

    return (
        <>
            <dl className={styles.resultMetrics} aria-label="Điểm của lượt tính điểm mới nhất">
                {metrics.map(({ label, tone, icon: Icon }, index) => (
                    <div key={tone} className={styles.resultMetric} data-tone={tone}>
                        <span className={styles.metricIcon} aria-hidden="true"><Icon /></span>
                        <div>
                            <dt>{label}</dt>
                            <dd>{hasScores ? `${examScoreNumber.format(statistics[index])}/${examScoreNumber.format(scale)}` : '—'}</dd>
                        </div>
                    </div>
                ))}
            </dl>
            <TeacherLateSubmissions examId={examId} rows={late.failed ? 'failed' : late.data ?? undefined} students={students} cancelled={exam.state === 'cancelled'}
                onRefresh={() => { refresh(); onRefresh() }} />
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
                            {[...classes].map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                        </select>
                        <label className={detailStyles.search}>
                            <Search size={18} aria-hidden="true" />
                            <input type="search" aria-label="Tìm học sinh" placeholder="Tìm học sinh…" value={query} onChange={event => setQuery(event.target.value)} />
                        </label>
                    </div>
                </div>
                {failed && <p className={detailStyles.notice} role="status">
                    {results ? 'Chưa cập nhật được bảng điểm.' : 'Chưa tải được bảng điểm.'}{' '}
                    <RetryButton onClick={refresh} />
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
                                        <td>{classes.get(examClassKey(row))}</td>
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
                <DialogHead icon={ClipboardList} title={<>Bài làm của {selected && studentIdentity(selected)}</>} id="teacher-exam-review-title" flush />
                {selected && <TeacherExamResultReview key={selected.attempt_id} examId={examId} attemptId={selected.attempt_id} />}
            </dialog>
        </>
    )
}
