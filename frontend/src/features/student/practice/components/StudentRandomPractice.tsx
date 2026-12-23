import { randomUuid } from '../../../../lib/randomUuid'
import { useInputDialog } from '../../../../components/useInputDialog'
import { useEffect, useState } from 'react'
import { Shuffle } from 'lucide-react'
import { getPendingRandom, startRandom } from '../services/studentPracticeService'
import type { BankQuestion, BankResult, PendingRandom, SavedCollection } from '../types/studentPracticeTypes'
import { StudentPracticeQuestion } from './StudentPracticeQuestion'
import styles from '../StudentPractice.module.css'

const keyOf = (item: BankQuestion) => JSON.stringify([item.paper_id, item.question.id])

function draw(pool: BankQuestion[], count: number) {
  const shuffled = [...pool]
  for (let i = 0; i < count; i++) {
    const j = i + Math.floor(Math.random() * (shuffled.length - i))
    const picked = shuffled[j]
    shuffled[j] = shuffled[i]
    shuffled[i] = picked
  }
  return shuffled.slice(0, count).map((item): [number, string] => [item.paper_id, item.question.id])
}

export function StudentRandomPractice({ questions, pool, refresh, close, collection }: {
  collection?: SavedCollection
  questions: BankQuestion[]
  pool: BankQuestion[]
  refresh: () => void
  close: () => void
}) {
  const { confirmAction, inputDialog } = useInputDialog()
  const [count, setCount] = useState<string>()
  const [session, setSession] = useState({ key: '', started: 0 })
  const [ids, setIds] = useState<string[]>([])
  const [pending, setPending] = useState<PendingRandom | null>(null)
  const [busy, setBusy] = useState(true)
  const [failed, setFailed] = useState(false)
  const [revision, setRevision] = useState(0)
  const [totals, setTotals] = useState({ correct: 0, checked: 0, answered: 0 })
  useEffect(() => {
    const controller = new AbortController()
    getPendingRandom(controller.signal).then(current => {
      if (!controller.signal.aborted) setPending(current)
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true)
    }).finally(() => {
      if (!controller.signal.aborted) setBusy(false)
    })
    return () => controller.abort()
  }, [revision])
  const [index, setIndex] = useState(0)
  const first = pool[0]
  const topic = first?.topic && pool.every(item => item.topic === first.topic) ? first.topic : ''
  const difficulty = first?.difficulty && pool.every(item => item.difficulty === first.difficulty) ? first.difficulty : null
  const amount = Number(count ?? Math.min(10, pool.length))
  const valid = Number.isInteger(amount) && amount > 0 && amount <= pool.length
  function resume(group: PendingRandom) {
    setSession({ key: group.key, started: Date.now() - group.elapsed * 1000 })
    setIds(group.questions.map(pair => JSON.stringify(pair)))
    setIndex(group.answered)
    setTotals({ correct: group.correct, checked: group.checked, answered: group.answered })
    setPending(group)
  }
  function checked(result: BankResult) {
    setTotals(previous => ({
      correct: previous.correct + Number(result.status === 'correct'),
      checked: previous.checked + Number(Boolean(result.status)),
      answered: previous.answered + 1,
    }))
  }
  function reload() {
    setIds([])
    setBusy(true)
    setFailed(false)
    setRevision(value => value + 1)
    refresh()
  }
  if (busy) return <p role="status">Đang tải lượt luyện…</p>
  if (failed) return <div role="alert" className="grid gap-3">
    Chưa đồng bộ được lượt luyện. Em tải lại để kiểm tra tiến độ nhé.
    <button className={styles.libraryOutline} onClick={reload}>Tải lại</button>
  </div>
  const available = new Set(questions.map(keyOf))
  const missing = collection?.questions.flatMap((pair, index) => available.has(JSON.stringify(pair)) ? [] : [index + 1])
  const sameCollection = collection && pending?.collection_id === collection.id
  const canResume = pending?.questions.slice(pending.answered).every(pair => available.has(JSON.stringify(pair)))

  if (!ids.length) return <form className="grid gap-4" onSubmit={async event => {
    event.preventDefault()
    if (busy || sameCollection || (collection ? missing?.length : !valid)) return
    if (pending && !await confirmAction('Bắt đầu bộ mới sẽ kết thúc lượt đang dở. Kết quả từng câu đã làm vẫn được giữ.', 'Bắt đầu bộ mới')) return
    setBusy(true)
    try {
      resume(await startRandom({
        key: randomUuid(), replace_key: pending?.key, collection_id: collection?.id,
        questions: collection?.questions ?? draw(pool, amount),
        topic, difficulty,
      }))
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }}>
    {inputDialog}
    {pending && <div className="grid gap-2 rounded-xl bg-blue-50 p-4 text-sm text-blue-950">
      <strong>{pending.title} · Đã làm {pending.answered}/{pending.questions.length} câu</strong>
      {canResume ? <button type="button" className={styles.libraryPrimary} onClick={() => resume(pending)}>
        Tiếp tục từ câu {pending.answered + 1}
      </button> : <p>Bộ đang dở có câu không còn trong ngân hàng. Em có thể chọn bộ khác.</p>}
    </div>}
    {collection ? <>
      <p>{collection.questions.length} câu · Luyện theo thứ tự đã lưu</p>
      {!!missing?.length && <p role="alert">Câu {missing.join(', ')} không còn trong ngân hàng hoặc đã bị thu hồi.</p>}
      {!sameCollection && <button className={styles.libraryPrimary} disabled={!!missing?.length}>Bắt đầu làm đề</button>}
    </> : <>
      <p className="text-sm text-slate-600">Mỗi câu chỉ xuất hiện một lần. Tiến độ được lưu sau khi em bấm Kiểm tra.</p>
      <label className="grid gap-1 justify-items-start">Số câu
        <input className={styles.librarySelect} type="number" min={1} max={Math.max(1, pool.length)} required
          value={count ?? (pool.length ? Math.min(10, pool.length) : '')} disabled={!pool.length}
          onChange={event => setCount(event.target.value)} />
      </label>
      <p role="status">{!pool.length ? 'Chưa có câu phù hợp với bộ lọc hiện tại.'
        : valid ? 'Có ' + pool.length + ' câu theo bộ lọc.' : 'Chọn từ 1 đến ' + pool.length + ' câu.'}</p>
      <button className={styles.libraryPrimary} disabled={!valid}><Shuffle size={17} /> {pending ? 'Tạo bộ mới' : 'Bắt đầu luyện'}</button>
    </>}
  </form>

  if (index === ids.length) {
    return <div className="grid gap-4 text-center">
      <h3 className="text-xl font-bold">Đã hoàn thành {ids.length} câu</h3>
      <p>Đã lưu bộ đề vào lịch sử luyện tập.</p>
      <p>Đúng {totals.correct}/{totals.checked} câu có đáp án.</p>
      {totals.checked < ids.length && <p>{ids.length - totals.checked} câu chưa có đáp án để đối chiếu.</p>}
      <button className={styles.libraryPrimary} onClick={reload}>{collection ? 'Làm lại' : 'Tạo lượt mới'}</button>
      <button className={styles.libraryOutline} onClick={close}>{collection ? 'Về kho đề' : 'Về kho câu hỏi'}</button>
    </div>
  }

  const current = questions.find(item => keyOf(item) === ids[index])
  if (!current) return <div role="alert">Câu hỏi không còn khả dụng. <button onClick={reload}>Chọn lại</button></div>
  return <div className="grid gap-4">
    <div className={styles.roundInfo}>
      <strong>Câu {index + 1} / {ids.length}</strong>
      <span>{[`Khối ${current.grade}`, current.lesson, current.exercise_type || (current.topic ? 'Chủ đề: ' + current.topic : ''), current.difficulty].filter(Boolean).join(' · ')}</span>
      <progress aria-label="Số câu đã trả lời" value={totals.answered} max={ids.length} />
    </div>
    <StudentPracticeQuestion key={session.key + ids[index]} item={current} refresh={refresh} close={close}
      progress={() => ({
        key: session.key, index, total: ids.length, topic, difficulty,
        elapsed: Math.min(86400, Math.max(0, Math.floor((Date.now() - session.started) / 1000))),
      })}
      reloadProgress={reload} onChecked={checked} />
    {totals.answered > index && <button className={`${styles.libraryPrimary} ${styles.practiceAction}`} onClick={() => setIndex(index + 1)}>
      {index + 1 === ids.length ? 'Xem kết quả' : 'Câu tiếp theo'}
    </button>}
  </div>
}
