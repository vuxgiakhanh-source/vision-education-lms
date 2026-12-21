import { Award, BarChart3, ChevronDown, Clock3, Trophy, Users } from 'lucide-react'
import { useEffect, useState } from 'react'
import { authenticatedApi } from '../../../auth/session/authenticatedApi'
import { useLiveRevision } from '../../../../lib/useLiveRevision'
import { readStudentLive } from '../../studentLiveReads'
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
type Ranking = { class_id: number | null; exam_id: number | null; classes: Choice[]; exams: Choice[]; rows: RankingRow[]; total_rows: number }

export function StudentExamLeaderboard() {
    const [examId, setExamId] = useState('')
    const [classId, setClassId] = useState('')
    const [data, setData] = useState<{ filter: string; ranking: Ranking }>()
    const [failedFilter, setFailedFilter] = useState<string>()
    const [retry, setRetry] = useState(0)
    const [limit, setLimit] = useState(30)
    const live = useLiveRevision(true, 'exams', 'scores', 'class_catalog')
    const filter = `${classId}/${examId}`
    useEffect(() => {
        const controller = new AbortController()
        const params = { class_id: classId || undefined, exam_id: examId || undefined, limit }
        readStudentLive('leaderboard', () => authenticatedApi.get<Ranking>('/student/exams/leaderboard', {
            signal: controller.signal,
            params,
        }).then(({ data }) => data), controller.signal, params).then(ranking => {
            if (controller.signal.aborted) return
            setFailedFilter(undefined)
            if (classId && ranking.class_id !== Number(classId)) {
                setClassId('')
                setExamId('')
                setLimit(30)
                return
            }
            if (examId && ranking.exam_id !== Number(examId)) {
                setExamId('')
                setLimit(30)
                return
            }
            setData({ filter, ranking })
        }).catch(() => {
            if (!controller.signal.aborted) setFailedFilter(filter)
        })
        return () => controller.abort()
    }, [classId, examId, filter, live, retry, limit])
    const isOverall = examId === ''
    const current = data?.filter === filter ? data.ranking : undefined
    const classes = data?.ranking.classes ?? []
    const exams = !classId || data?.ranking.class_id === Number(classId) ? data?.ranking.exams : undefined
    const ranking = current?.rows ?? []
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
                        <select className="bg-[var(--dashboard-card-fill)]! text-[.84rem]!" value={examId} onChange={event => {
                            if (!classId && data?.ranking.class_id) setClassId(String(data.ranking.class_id))
                            setExamId(event.target.value)
                            setLimit(30)
                        }} aria-label="Kỳ thi xếp hạng">
                            <option value="">Tất cả kỳ thi</option>
                            {exams?.map(exam => <option key={exam.id} value={exam.id}>{exam.name}</option>)}
                        </select>
                        <ChevronDown aria-hidden="true" />
                    </span>
                    <span className={styles.select}>
                        <select className="bg-[var(--dashboard-card-fill)]! text-[.84rem]!" value={classId || data?.ranking.class_id || ''} onChange={event => {
                            setClassId(event.target.value)
                            setExamId('')
                            setLimit(30)
                        }} aria-label="Lớp xếp hạng">
                            {!classes.length && <option value="">Chưa có lớp</option>}
                            {classes.map(classroom => <option key={classroom.id} value={classroom.id}>{classroom.name}</option>)}
                        </select>
                        <ChevronDown aria-hidden="true" />
                    </span>
                </div>
            </header>

            {failedFilter === filter ? <p role="alert">Chưa tải được xếp hạng. <button type="button" onClick={() => {
                setFailedFilter(undefined)
                setRetry(n => n + 1)
            }}>Thử lại</button></p>
                : !current ? <p role="status">Đang tải xếp hạng…</p>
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
            {current && current.rows.length < current.total_rows && limit < 500 &&
                <button type="button" onClick={() => setLimit(current => Math.min(500, current + 30))}>Xem thêm hạng</button>}
            </>}
        </section>
    )
}
