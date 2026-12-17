import { ChevronDown } from 'lucide-react'
import { useState } from 'react'
import { allExamsId, getSampleLeaderboard, sampleClasses, sampleExams } from './sampleLeaderboard'
import styles from './StudentExamLeaderboard.module.css'

const points = new Intl.NumberFormat('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const medalNames = ['Huy chương vàng', 'Huy chương bạc', 'Huy chương đồng']

function formatDuration(seconds: number) {
    const roundedSeconds = Math.round(seconds)
    return `${Math.floor(roundedSeconds / 60)}:${String(roundedSeconds % 60).padStart(2, '0')}`
}

function initials(name: string) {
    return name.split(' ').slice(-2).map(word => word[0]).join('')
}

export function StudentExamLeaderboard() {
    const [examId, setExamId] = useState('exam-03')
    const [classId, setClassId] = useState<'12a' | '12b'>('12a')
    const isOverall = examId === allExamsId
    const ranking = getSampleLeaderboard(examId, classId)
    const leaders = ranking.slice(0, 3)
    const otherStudents = ranking.slice(3)

    return (
        <section className={styles.panel} aria-labelledby="student-leaderboard-title">
            <header className={styles.header}>
                <div>
                    <h2 id="student-leaderboard-title">Bảng xếp hạng</h2>
                    <p className={styles.sample}>Dữ liệu mẫu</p>
                </div>
                <div className={styles.filters}>
                    <span className={styles.select}>
                        <select value={examId} onChange={event => setExamId(event.target.value)} aria-label="Kỳ thi xếp hạng">
                            {sampleExams.map(exam => <option key={exam.id} value={exam.id}>{exam.name}</option>)}
                        </select>
                        <ChevronDown aria-hidden="true" />
                    </span>
                    <span className={styles.select}>
                        <select value={classId} onChange={event => setClassId(event.target.value === '12b' ? '12b' : '12a')} aria-label="Lớp xếp hạng">
                            {sampleClasses.map(classroom => <option key={classroom.id} value={classroom.id}>{classroom.name}</option>)}
                        </select>
                        <ChevronDown aria-hidden="true" />
                    </span>
                </div>
            </header>

            <ol className={styles.leaders} aria-label="Ba học sinh dẫn đầu">
                {leaders.map((entry, index) => (
                    <li key={entry.name} data-place={index + 1}>
                        <span className={styles.medal} role="img" aria-label={medalNames[index]}>
                            <span className={styles.medalFace} aria-hidden="true">{index + 1}</span>
                        </span>
                        <span className={styles.avatar} aria-hidden="true">{initials(entry.name)}</span>
                        <span className={styles.identity}>
                            <strong>{entry.name}</strong>
                            {entry.isSelf && <span className={styles.selfBadge}>Bạn (mẫu)</span>}
                        </span>
                        <strong className={styles.points}>{points.format(entry.score)}</strong>
                    </li>
                ))}
            </ol>

            <div className={styles.tableWrap}>
                <table className={styles.table}>
                    <caption className="sr-only">Các vị trí còn lại trong bảng xếp hạng</caption>
                    <thead>
                        <tr>
                            <th scope="col">Hạng</th>
                            <th scope="col">Học sinh</th>
                            <th scope="col">{isOverall ? 'Điểm TB' : 'Điểm'}</th>
                            <th scope="col">{isOverall ? 'Thời gian làm bài TB' : 'Thời gian làm bài'}</th>
                        </tr>
                    </thead>
                    <tbody>
                        {otherStudents.map((entry, index) => (
                            <tr key={entry.name} data-self={entry.isSelf || undefined}>
                                <td>{index + 4}</td>
                                <th scope="row">
                                    <span className={styles.identity}>
                                        <span>{entry.name}</span>
                                        {entry.isSelf && <span className={styles.selfBadge}>Bạn (mẫu)</span>}
                                    </span>
                                </th>
                                <td className={styles.points}>{points.format(entry.score)}</td>
                                <td><time dateTime={`PT${entry.seconds}S`}>{formatDuration(entry.seconds)}</time></td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </section>
    )
}
