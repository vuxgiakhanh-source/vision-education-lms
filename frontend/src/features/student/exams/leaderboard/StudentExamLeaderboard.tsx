import { Award, BarChart3, ChevronDown, Clock3, Trophy, Users } from 'lucide-react'
import { useState } from 'react'
import { allExamsId, getSampleLeaderboard, sampleClasses, sampleExams } from './sampleLeaderboard'
import styles from './StudentExamLeaderboard.module.css'
import layout from '../overview/components/StudentExamOverview.module.css'

const points = new Intl.NumberFormat('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const rankTones = ['bg-[#fff1dc] text-[#945b16]', 'bg-[#e7edf6] text-[#405673]', 'bg-[#f9e9df] text-[#884f30]']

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
                    <h2 id="student-leaderboard-title" className={`${layout.heading} text-[1.1rem]! font-[750]! tracking-[-.025em]!`}>
                        <BarChart3 aria-hidden="true" />Bảng xếp hạng
                    </h2>
                    <p className={styles.sample}>Dữ liệu mẫu</p>
                </div>
                <div className={styles.filters}>
                    <span className={styles.select}>
                        <select className="bg-[var(--dashboard-card-fill)]! text-[.84rem]!" value={examId} onChange={event => setExamId(event.target.value)} aria-label="Kỳ thi xếp hạng">
                            {sampleExams.map(exam => <option key={exam.id} value={exam.id}>{exam.name}</option>)}
                        </select>
                        <ChevronDown aria-hidden="true" />
                    </span>
                    <span className={styles.select}>
                        <select className="bg-[var(--dashboard-card-fill)]! text-[.84rem]!" value={classId} onChange={event => setClassId(event.target.value === '12b' ? '12b' : '12a')} aria-label="Lớp xếp hạng">
                            {sampleClasses.map(classroom => <option key={classroom.id} value={classroom.id}>{classroom.name}</option>)}
                        </select>
                        <ChevronDown aria-hidden="true" />
                    </span>
                </div>
            </header>

            <ol className={styles.leaders} aria-label="Ba học sinh dẫn đầu">
                {leaders.map((entry, index) => (
                    <li key={entry.name} className="border-[#e3ebf7]! bg-[#f8fafd]!">
                        <span className={`grid size-[2.15rem] place-items-center rounded-[.55rem] ${rankTones[index]}`} aria-label={`Hạng ${index + 1}`} role="img">
                            {index === 0 ? <Trophy className="size-[52%]" aria-hidden="true" /> : <Award className="size-[52%]" aria-hidden="true" />}
                        </span>
                        <span className={`${styles.avatar} bg-[#e3eeff]! text-[.82rem]! text-[#225fc7]!`} aria-hidden="true">{initials(entry.name)}</span>
                        <span className={`${styles.identity} text-[.95rem]! tracking-[-.02em]`}>
                            <strong className="font-bold">{entry.name}</strong>
                            {entry.isSelf && <span className={`${styles.selfBadge} text-[.69rem]!`}>Bạn (mẫu)</span>}
                        </span>
                        <strong className={`${styles.points} text-[.95rem]! font-bold!`}>{points.format(entry.score)}</strong>
                    </li>
                ))}
            </ol>

            <div className={styles.tableWrap}>
                <table className={styles.table}>
                    <caption className="sr-only">Các vị trí còn lại trong bảng xếp hạng</caption>
                    <thead className="bg-[#dfeafb]! [&_th]:font-semibold! [&_th]:text-[#18365f]!">
                        <tr>
                            <th scope="col">Hạng</th>
                            <th scope="col"><span className="inline-flex items-center gap-1.5"><Users className="hidden size-3.5 text-[#386398] sm:block" aria-hidden="true" />Học sinh</span></th>
                            <th scope="col">{isOverall ? 'Điểm TB' : 'Điểm'}</th>
                            <th scope="col"><span className="inline-flex items-center gap-1.5"><Clock3 className="hidden size-3.5 shrink-0 text-[#386398] sm:block" aria-hidden="true" />{isOverall ? 'Thời gian làm bài TB' : 'Thời gian làm bài'}</span></th>
                        </tr>
                    </thead>
                    <tbody className="text-[.84rem] [&_tr:hover]:bg-[#f2f7ff] [&_th]:font-semibold!">
                        {otherStudents.map((entry, index) => (
                            <tr key={entry.name} data-self={entry.isSelf || undefined}>
                                <td>{index + 4}</td>
                                <th scope="row">
                                    <span className={styles.identity}>
                                        <span>{entry.name}</span>
                                        {entry.isSelf && <span className={`${styles.selfBadge} text-[.69rem]!`}>Bạn (mẫu)</span>}
                                    </span>
                                </th>
                                <td className={`${styles.points} font-bold! text-[#17345b]`}>{points.format(entry.score)}</td>
                                <td><time dateTime={`PT${entry.seconds}S`}>{formatDuration(entry.seconds)}</time></td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </section>
    )
}
