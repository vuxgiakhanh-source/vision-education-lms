import { examClassKey, examClassLabels } from '../../examClasses'
import Link from 'next/link'
import { ArrowRight, ChartNoAxesCombined } from 'lucide-react'
import type { ExamMonitorStudent } from '../../overview/services/publishedExamService'
import { examProgressGroups, examScoreNumber, examStudentGroup, type ExamProgressGroup } from '../teacherExamStatus'
import styles from '../TeacherExamDetails.module.css'

type Counts = Record<ExamProgressGroup, number>

export function TeacherExamProgress({ examId, students, description, readOnly }: {
    readOnly?: boolean
    examId: number
    students: ExamMonitorStudent[]
    description: string | null
}) {
    const total: Counts = { submitted: 0, in_progress: 0, not_started: 0 }
    const labels = examClassLabels(students, 'Giao riêng')
    const byClass = new Map<string, Counts>()
    const submitted: ExamMonitorStudent[] = []
    let disconnected = 0

    for (const student of students) {
        const group = examStudentGroup(student.state)
        total[group]++
        const classKey = examClassKey(student)
        const counts = byClass.get(classKey) ?? { submitted: 0, in_progress: 0, not_started: 0 }
        counts[group]++
        byClass.set(classKey, counts)
        if (student.state === 'disconnected') disconnected++
        if (group === 'submitted') submitted.push(student)
    }

    const classes = [...labels.keys()]
    const recent = submitted.filter(student => student.submitted_at !== null)
        .sort((a, b) => (b.submitted_at ?? '').localeCompare(a.submitted_at ?? ''))
        .slice(0, 3)
    const scores = submitted.flatMap(student => {
        const max = Number(student.max_score)
        const score = Number(student.score)
        return student.score !== null && max > 0 && Number.isFinite(max) && Number.isFinite(score) ? [{ score, max }] : []
    })
    const firstMax = scores[0]?.max
    const scoreScale = firstMax !== undefined && scores.every(({ max }) => max === firstMax) ? firstMax : 10
    const values = scores.map(({ score, max }) => score * scoreScale / max)
    const average = values.reduce((sum, value) => sum + value, 0) / (values.length || 1)
    const resultLink = `/teacher-exams/${examId}?tab=results`

    return (
        <div className={styles.progressLayout}>
            <section className={styles.panel} aria-labelledby="teacher-exam-progress-title">
                <header className={styles.progressHeading}>
                    <h2 id="teacher-exam-progress-title">Tiến độ kỳ thi</h2>
                    <span>{students.length} học sinh</span>
                </header>
                {description && <p className={styles.description}>{description}</p>}
                <div className={styles.progressTrack} aria-hidden="true">
                    {examProgressGroups.map(({ value }) => total[value] > 0 && (
                        <span key={value} data-group={value} style={{ flexGrow: total[value] }} />
                    ))}
                </div>
                <ul className={styles.progressLinks}>
                    {examProgressGroups.map(({ value, label }) => (
                        <li key={value}>
                            <Link href={`/teacher-exams/${examId}?status=${value}`} data-group={value}>
                                <strong>{total[value]}</strong> {label}
                            </Link>
                        </li>
                    ))}
                </ul>
                {disconnected > 0 && <p className={styles.progressHint}>{disconnected} học sinh đang thi lâu chưa cập nhật.</p>}

                <div className={styles.progressSection}>
                    <h3 id="teacher-exam-classes-title">Tiến độ theo lớp</h3>
                    {classes.length ? (
                        <div className={styles.classScroll} tabIndex={0} role="region" aria-labelledby="teacher-exam-classes-title">
                            <table className={styles.classTable}>
                                <thead>
                                    <tr>{['Lớp', 'Được giao', 'Đang thi', 'Đã nộp', 'Chưa vào'].map(label => (
                                        <th key={label} scope="col">{label}</th>
                                    ))}</tr>
                                </thead>
                                <tbody>
                                    {classes.map(id => {
                                        const label = labels.get(id)
                                        const counts = byClass.get(id)!
                                        const assigned = counts.submitted + counts.in_progress + counts.not_started
                                        return (
                                            <tr key={id}>
                                                <th scope="row">{label}</th>
                                                <td>{assigned}</td>
                                                <td>{counts.in_progress}</td>
                                                <td><span className={styles.classProgress}>
                                                    {counts.submitted}<progress max={assigned} value={counts.submitted}
                                                        aria-label={`${label}: ${counts.submitted} trên ${assigned} học sinh đã nộp`} />
                                                </span></td>
                                                <td>{counts.not_started}</td>
                                            </tr>
                                        )
                                    })}
                                </tbody>
                            </table>
                        </div>
                    ) : <p className={styles.progressHint}>Kỳ thi chưa có học sinh.</p>}
                </div>
            </section>
            <section className={styles.panel} aria-labelledby="teacher-exam-quick-results">
                <header className={styles.progressHeading}>
                    <h2 id="teacher-exam-quick-results"><ChartNoAxesCombined aria-hidden="true" />Kết quả nhanh</h2>
                    {!readOnly && <Link className={styles.resultsLink} href={resultLink}>Mở bảng điểm <ArrowRight size={17} aria-hidden="true" /></Link>}
                </header>
                {values.length > 0 ? (
                    <>
                        <dl className={styles.quickScores}>
                            <div><dt>Điểm trung bình</dt><dd>{examScoreNumber.format(average)}/{examScoreNumber.format(scoreScale)}</dd></div>
                            <div><dt>Điểm cao nhất</dt><dd>{examScoreNumber.format(Math.max(...values))}/{examScoreNumber.format(scoreScale)}</dd></div>
                        </dl>
                        <p className={styles.progressHint}>{values.length} bài đã chấm{values.length !== submitted.length ? ` trên ${submitted.length} bài đã nộp` : ''}</p>
                    </>
                ) : <p className={styles.progressHint}>Chưa có bài đã chấm.</p>}
                <div className={styles.progressSection}>
                    <h3>Bài nộp gần đây</h3>
                    {recent.length ? (
                        <ul className={styles.recentSubmissions}>
                            {recent.map(student => (
                                <li key={student.student_id}>
                                    <span className={styles.avatar} aria-hidden="true">{student.full_name.trim().split(/\s+/).slice(-2).map(word => word.charAt(0)).join('').toLocaleUpperCase('vi')}</span>
                                    <div>
                                        <strong>{student.full_name}</strong>
                                        <span>{student.class_name ?? 'Giao riêng'} · {student.submitted_at?.slice(11, 16)}</span>
                                    </div>
                                    <span className={styles.recentScore}>{student.score != null && student.max_score != null
                                        ? `${examScoreNumber.format(Number(student.score))}/${examScoreNumber.format(Number(student.max_score))}`
                                        : 'Chờ chấm'}</span>
                                </li>
                            ))}
                        </ul>
                    ) : <p className={styles.progressHint}>Chưa có bài nộp.</p>}
                </div>
            </section>
        </div>
    )
}
