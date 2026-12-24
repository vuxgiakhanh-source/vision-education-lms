import { summaryArrow } from '../../../../components/selectArrowClasses'
import { randomUuid } from '../../../../lib/randomUuid'
import { useInputDialog } from '../../../../components/useInputDialog'
import { useCallback, useRef, useState } from 'react'
import { ExamAnswerFields } from '../../../../components/exams/ExamAnswerFields'
import { ExamQuestionText } from '../../../../components/exams/ExamQuestionText'
import { ExamPdf } from '../../../../components/exams/ExamPdf'
import type { ExamAnswer } from '../../../../components/exams/examPaperTypes'
import { addPracticeQuestion, loadQuestionMedia, questionAction } from '../services/studentPracticeService'
import type { BankQuestion, BankResult, RandomProgress, RandomReview } from '../types/studentPracticeTypes'
import { compactPaper } from '../../../../components/exams/examPaperClasses'
import styles from '../studentPracticeClasses'

export function StudentPracticeQuestion({ item, refresh, close, onChecked, progress, review, reloadProgress }: {
  reloadProgress?: () => void
  progress?: () => RandomProgress
  review?: NonNullable<RandomReview['result']>
  onChecked?: (result: BankResult) => void
  item: BankQuestion
  refresh: () => void
  close: () => void
}) {
  const { confirmAction, inputDialog } = useInputDialog()
  const [answer, setAnswer] = useState<ExamAnswer | undefined>(review?.answer)
  const [keyAnswer, setKeyAnswer] = useState<ExamAnswer>()
  const [keyAdded, setKeyAdded] = useState(false)
  const [result, setResult] = useState<BankResult | undefined>(review)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const request = useRef<{ body: string; key: string }>(undefined)
  const { question, paper_id: paperId } = item
  const loadImage = useCallback((reference: string, signal: AbortSignal) =>
    loadQuestionMedia(paperId, signal, reference), [paperId])
  const loadPdf = useCallback((signal: AbortSignal) => loadQuestionMedia(paperId, signal), [paperId])

  const ready = question.type === 'true_false'
    ? typeof answer === 'object' && (question.statements ?? ['a', 'b', 'c', 'd']).every(key => typeof answer[key] === 'boolean')
    : typeof answer === 'string' && !!answer.trim()

  async function save(body: Parameters<typeof questionAction>[2]) {
    if (busy) return
    setBusy(true)
    setNotice('')
    try {
      const fingerprint = JSON.stringify(body)
      if (request.current?.body !== fingerprint) request.current = { body: fingerprint, key: randomUuid() }
      const data = await questionAction(item, request.current.key, body, progress?.())
      request.current = undefined
      if (body.action === 'answer') {
        setResult(data)
        onChecked?.(data)
      }
      if (body.action === 'key') {
        setKeyAdded(true)
        if (result) setResult(data)
        setNotice('Đã bổ sung đáp án và đối chiếu lượt gần nhất.')
      }
      if (body.action === 'tag') setNotice('Đã lưu phân loại.')
      if (body.action === 'remove') close()
      refresh()
    } catch {
      setNotice('Chưa lưu được. Kiểm tra nội dung và thử lại.')
    } finally {
      setBusy(false)
    }
  }

  return <div className={`${styles.practiceItem} ${compactPaper}`}>
    {inputDialog}
    {item.kind === 'pdf' ? <>
      <strong>{item.title}</strong>
      <ExamPdf loadPdf={loadPdf} initialPage={question.page ?? 1} allowExternal={false} allowZoom />
    </> : <div className={styles.practiceStem}>
      <ExamQuestionText blocks={question.content?.stem} edit={question.content?.edits.stem} loadImage={loadImage} />
    </div>}
    <ExamAnswerFields question={question} answer={answer} onAnswer={setAnswer} disabled={busy || !!result}
      loadImage={loadImage} correct={result?.correct}
      shortAnswerMatches={result?.status ? result.status === 'correct' : undefined} />
    {result ? <p role="status" className={styles.practiceFeedback} data-result={result.status}>
      {result.status === 'correct' ? 'Chính xác' : result.status === 'partial'
        ? `Đúng ${result.right}/${result.total} ý` : result.status ? 'Chưa đúng' : 'Đã làm · Chưa có đáp án để đối chiếu'}
      {question.type === 'short_answer' && result.correct && ` · Đáp án ${String(result.correct)}`}
    </p> : <button className={`${styles.libraryPrimary} ${styles.practiceAction}`} disabled={busy || !ready}
      onClick={() => answer && void save({ action: 'answer', answer })}>Kiểm tra</button>}
    {!progress && !review && item.owner === 'student' && !keyAdded && (result ? !result.status : item.status === 'pending') &&
      <details>
        <summary className={`${summaryArrow} font-bold`}>Bổ sung đáp án đúng</summary>
        <ExamAnswerFields question={question} answer={keyAnswer} onAnswer={setKeyAnswer} disabled={busy} loadImage={loadImage} />
        <button className={styles.libraryOutline} disabled={busy || !keyAnswer} onClick={async () => {
          if (keyAnswer && await confirmAction('Dùng đáp án này để đối chiếu lượt gần nhất và những lần làm sau?', 'Lưu đáp án')) {
            void save({ action: 'key', answer: keyAnswer })
          }
        }}>Xác nhận đáp án</button>
      </details>}
    {!onChecked && !review && !item.shared_classification && <form className="flex flex-wrap gap-2" onSubmit={event => {
      event.preventDefault()
      const form = new FormData(event.currentTarget)
      void save({ action: 'tag', chapter: String(form.get('chapter')), topic: String(form.get('topic')) })
    }}>
      <input name="chapter" aria-label="Chương" placeholder="Chương" defaultValue={item.chapter} maxLength={100} className={styles.librarySelect} />
      <input name="topic" aria-label="Dạng bài" placeholder="Dạng bài" defaultValue={item.topic} maxLength={100} className={styles.librarySelect} />
      <button className={styles.libraryOutline} disabled={busy}>Lưu phân loại</button>
    </form>}
    {notice && <p role="status">{notice}</p>}
    {notice && reloadProgress && <button type="button" className={styles.libraryOutline} onClick={reloadProgress}>
      Tải lại tiến độ đã lưu
    </button>}
    {!onChecked && !review && <button disabled={busy} className="justify-self-start text-red-700" onClick={async () => {
      if (await confirmAction('Bỏ câu này khỏi ngân hàng của em? Đề chứa câu này vẫn được giữ.', 'Bỏ câu', true)) void save({ action: 'remove' })
    }}>Bỏ khỏi ngân hàng</button>}
  </div>
}

export function StudentAddQuestion({ onSaved }: { onSaved: () => void }) {
  const [busy, setBusy] = useState(false)
  const [kind, setKind] = useState('short_answer')
  const [failed, setFailed] = useState(false)
  const request = useRef<{ body: string; key: string }>(undefined)
  return <form className="grid gap-3" onSubmit={async event => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const title = String(form.get('question')).trim()
    if (!title || busy) return
    setBusy(true)
    try {
      const body = JSON.stringify(Array.from(form.entries()))
      if (request.current?.body !== body) request.current = { body, key: randomUuid() }
      await addPracticeQuestion(form, request.current.key)
      onSaved()
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }}>
    <label>Loại câu hỏi<select name="kind" value={kind} onChange={event => setKind(event.target.value)} className={styles.librarySelect}>
      <option value="short_answer">Trả lời ngắn</option>
      <option value="multiple_choice">Trắc nghiệm</option>
      <option value="true_false">Đúng / sai</option>
    </select></label>
    <label>Nội dung câu hỏi<textarea name="question" className={styles.librarySelect} rows={3} required /></label>
    {kind === 'short_answer' && <label>Đáp án (nếu có)<input name="answer" maxLength={50} className={styles.librarySelect} /></label>}
    {kind === 'multiple_choice' && <>
      {['A', 'B', 'C', 'D'].map(label => <label key={label}>Phương án {label}
        <input name={label} className={styles.librarySelect} required />
      </label>)}
      <label>Đáp án<select name="answer" className={styles.librarySelect}>
        <option value="">Chưa có đáp án</option>
        {['A', 'B', 'C', 'D'].map(label => <option key={label}>{label}</option>)}
      </select></label>
    </>}
    {kind === 'true_false' && ['a', 'b', 'c', 'd'].map(label => <div key={label} className="flex gap-2">
      <input aria-label={`Ý ${label}`} name={label} placeholder={`Ý ${label}`} className={styles.librarySelect} required />
      <select aria-label={`Đáp án ý ${label}`} name={`key-${label}`} className={styles.librarySelect} required>
        <option value="">Chọn</option><option value="true">Đúng</option><option value="false">Sai</option>
      </select>
    </div>)}
    <label>Khối lớp<select name="grade" className={styles.librarySelect}>
      <option value="">Khối của em</option>{[10, 11, 12].map(grade => <option key={grade}>{grade}</option>)}
    </select></label>
    <label>Chương<input name="chapter" className={styles.librarySelect} maxLength={100} /></label>
    <label>Dạng bài<input name="topic" className={styles.librarySelect} maxLength={100} /></label>
    {failed && <p role="alert">Chưa lưu được câu hỏi. Hãy thử lại.</p>}
    <button className={styles.libraryPrimary} disabled={busy}>Thêm vào ngân hàng</button>
  </form>
}
