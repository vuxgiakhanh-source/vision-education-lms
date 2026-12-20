import { Award, BarChart3, ChevronDown, Clock3, Trophy, Users } from 'lucide-react'
import { useEffect, useState } from 'react'
import { authenticatedApi } from '../../../auth/session/authenticatedApi'
import { useLiveRevision } from '../../../../lib/useLiveRevision'
import styles from './StudentExamLeaderboard.module.css'
import layout from '../overview/components/StudentExamOverview.module.css'

const points = new Intl.NumberFormat('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const rankTones = ['bg-[#fff1dc] text-[#945b16]', 'bg-[#e7edf6] text-[#405673]', 'bg-[#f9e9df] text-[#884f30]']

function formatDuration(seconds: number) {
    const roundedSeconds = Math.round(seconds)
    return `${Math.floor(roundedSeconds / 60)}:${String(roundedSeconds % 60).padStart(2, '0')}`
}

type Choice = { id: number; name: string }
type RankingRow = { rank: number; score: number; seconds: number; is_self: boolean }
type Ranking = { class_id: number | null; classes: Choice[]; exams: Choice[]; rows: RankingRow[] }

export function StudentExamLeaderboard() {
    const [examId, setExamId] = useState('')
    const [classId, setClassId] = useState('')
    const [data, setData] = useState<Ranking>()
    const [error, setError] = useState(false)
    const [retry, setRetry] = useState(0)
    const live = useLiveRevision(true, 'exams', 'scores')
    useEffect(() => {
        const controller = new AbortController()
        authenticatedApi.get<Ranking>('/student/exams/leaderboard', {
            signal: controller.signal,
            params: { class_id: classId || undefined, exam_id: examId || undefined },
        }).then(response => {
            if (controller.signal.aborted) return
            setData(response.data)
            setError(false)
        }).catch(() => {
            if (!controller.signal.aborted) setError(true)
        })
        return () => controller.abort()
    }, [classId, examId, live, retry])
    const isOverall = examId === ''
    const ranking = data?.rows ?? []
    const leaders = ranking.slice(0, 3)
    const otherStudents = ranking.slice(3)

    return (
        <section className={styles.panel} aria-labelledby="student-leaderboard-title">
            <header className={styles.header}>
                <div>
                    <h2 id="student-leaderboard-title" className={`${layout.heading} text-[1.1rem]! font-[750]! tracking-[-.025em]!`}>
                        <BarChart3 aria-hidden="true" />Bảng xếp hạng
                    </h2>
                    <p className={styles.sample}>Kỳ thi tập trung đã công bố kết quả</p>
                </div>
                <div className={styles.filters}>
                    <span className={styles.select}>
                        <select className="bg-[var(--dashboard-card-fill)]! text-[.84rem]!" value={examId} onChange={event => setExamId(event.target.value)} aria-label="Kỳ thi xếp hạng">
                            <option value="">Tất cả kỳ thi</option>
                            {data?.exams.map(exam => <option key={exam.id} value={exam.id}>{exam.name}</option>)}
                        </select>
                        <ChevronDown aria-hidden="true" />
                    </span>
                    <span className={styles.select}>
                        <select className="bg-[var(--dashboard-card-fill)]! text-[.84rem]!" value={classId || data?.class_id || ''} onChange={event => {
                            setData(undefined)
                            setClassId(event.target.value)
                            setExamId('')
                        }} aria-label="Lớp xếp hạng">
                            {!data?.classes.length && <option value="">Chưa có lớp</option>}
                            {data?.classes.map(classroom => <option key={classroom.id} value={classroom.id}>{classroom.name}</option>)}
                        </select>
                        <ChevronDown aria-hidden="true" />
                    </span>
                </div>
            </header>

            {error ? <p role="alert">Chưa tải được xếp hạng. <button type="button" onClick={() => setRetry(n => n + 1)}>Thử lại</button></p>
                : !data ? <p role="status">Đang tải xếp hạng…</p>
                : !ranking.length && <p>Chưa có kết quả kỳ thi đủ điều kiện xếp hạng.</p>}
            {ranking.length > 0 && <>
            <ol className={styles.leaders} aria-label="Ba học sinh dẫn đầu">
                {leaders.map((entry, index) => (
                    <li key={index} className="border-[#e3ebf7]! bg-[#f8fafd]!">
                        <span className={`grid size-[2.15rem] place-items-center rounded-[.55rem] ${rankTones[index]}`} aria-label={`Hạng ${entry.rank}`} role="img">
                            {index === 0 ? <Trophy className="size-[52%]" aria-hidden="true" /> : <Award className="size-[52%]" aria-hidden="true" />}
                        </span>
                        <span className={`${styles.avatar} bg-[#e3eeff]! text-[.82rem]! text-[#225fc7]!`} aria-hidden="true">{entry.rank}</span>
                        <span className={`${styles.identity} text-[.95rem]! tracking-[-.02em]`}>
                            <strong className="font-bold">{entry.is_self ? 'Bạn' : 'Học sinh'}</strong>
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
                            <tr key={index} data-self={entry.is_self || undefined}>
                                <td>{entry.rank}</td>
                                <th scope="row">
                                    <span className={styles.identity}>
                                        <span>{entry.is_self ? 'Bạn' : 'Học sinh'}</span>
                                    </span>
                                </th>
                                <td className={`${styles.points} font-bold! text-[#17345b]`}>{points.format(entry.score)}</td>
                                <td><time dateTime={`PT${entry.seconds}S`}>{formatDuration(entry.seconds)}</time></td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            </>}
        </section>
    )
}
