import { randomUuid } from '../../../../lib/randomUuid'
import { ChevronLeft, ChevronRight, Save } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { TeacherDocxBlocks } from '../../../teacher/exams/imports/review/docx/components/TeacherDocxBlocks'
import type { UploadedExamSource } from '../../../teacher/exams/imports/services/sourceFileService'
import { practiceError, previewPractice, savePracticePreview, type PreviewSection, type PracticeLabels } from '../services/studentPracticeService'
import { TeacherReviewQuestionStrip } from '../../../teacher/exams/imports/review/components/TeacherReviewQuestionStrip'
import '../../../teacher/exams/TeacherExamForm.css'
import '../../../teacher/exams/imports/review/components/TeacherExamReview.css'
import styles from './StudentPracticeUpload.module.css'

const labels = { multiple_choice: 'Trắc nghiệm', true_false: 'Đúng / Sai', short_answer: 'Trả lời ngắn', unknown: 'Chưa rõ loại câu' }

export default function StudentPracticeUpload({ filename, source, onBack, onSaved }: {
  filename: string
  source: UploadedExamSource
  onBack: () => void
  onSaved: () => void
}) {
  const [sections, setSections] = useState<PreviewSection[]>()
  const [categories, setCategories] = useState<string[]>([])
  const [edits, setEdits] = useState<Record<number, PracticeLabels>>({})
  const [selectedExam, setExam] = useState<number>()
  const [index, setIndex] = useState(0)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const keys = useRef(new Map<number, string>())
  const pending = useRef(false)
  useEffect(() => {
    const controller = new AbortController()
    previewPractice(source, controller.signal).then(result => {
      if (!controller.signal.aborted) {
        setSections(result.sections)
        setCategories(result.categories)
      }
    }).catch(reason => {
      if (!controller.signal.aborted) setError(practiceError(reason).detail.message || 'Không đọc được đề. Em hãy chọn lại tệp.')
    })
    return () => controller.abort()
  }, [source])

  const exams = [...new Set(sections?.map(s => s.exam))]
  const exam = selectedExam ?? exams[0]
  const parts = sections?.filter(s => s.exam === exam) ?? []
  const questions = parts.flatMap((section, part) => section.questions.map(q => ({ ...q, part })))
  const paperLabels = edits[exam] ?? parts[0]?.paper_labels ?? { grade: null, category: null }
  function updateLabels(patch: Partial<PracticeLabels>) {
    setEdits(previous => ({ ...previous, [exam]: { ...paperLabels, ...patch } }))
  }
  const active = questions[index]
  const count = questions.filter(q => q.has_answer).length
  const title = (filename.replace(/\.(docx|pdf)$/i, '').trim().slice(0, 230) || 'Đề tự luyện') +
    (exams.length > 1 ? ' · Đề ' + exam : '')
  const unknown = questions.find(q => q.type === 'unknown')

  async function save() {
    if (pending.current || !active || unknown) return
    pending.current = true
    setSaving(true)
    setError('')
    try {
      const key = keys.current.get(exam) ?? randomUuid()
      keys.current.set(exam, key)
      await savePracticePreview(source, exam, title, key, paperLabels)
      onSaved()
    } catch (reason) {
      setError(practiceError(reason).detail.message || 'Chưa lưu được đề. Em hãy thử lại.')
    } finally {
      pending.current = false
      setSaving(false)
    }
  }

  const pane = useRef<HTMLDivElement>(null)
  useEffect(() => {
    pane.current?.scrollTo({ top: 0 })
  }, [index, exam])

  const start = questions.findIndex(q => q.part === active?.part)
  const back = <button className="exam-button" disabled={saving} aria-label="Quay lại tải đề" onClick={onBack}>
    <ChevronLeft aria-hidden />
  </button>

  return <div id="teacher-exams-view" className={`teacher-reference-main ${styles.preview}`} data-exam-review="" data-student-exam-active="">
    {!active ? <header className="exam-review-source-heading">{back}
      <p role="status">{error || (sections ? 'Không tìm thấy câu hỏi. Em hãy kiểm tra lại tệp.' : 'Đang đọc đề…')}</p>
    </header> :
      <section id="exam-review" className={styles.layout} aria-label="Xem trước đề">
        <header className="exam-review-toolbar">
          <div className="exam-review-source-heading">{back}<h2>Xem trước đề</h2></div>
          <span className="exam-review-note">{parts.length} phần · {questions.length} câu</span>
        </header>
        <div className={styles.body} ref={pane}>
          {exams.length > 1 && <select aria-label="Chọn đề" disabled={saving} value={exam} onChange={event => {
            setExam(Number(event.target.value))
            setIndex(0)
            setError('')
          }}>{exams.map(n => <option key={n} value={n}>Đề {n}</option>)}</select>}
          <fieldset className="grid min-w-0 gap-3 sm:grid-cols-2" disabled={saving}>
            <legend className="mb-2 text-sm font-semibold">Phân loại cả đề (không bắt buộc)</legend>
            <label className="grid min-w-0 gap-1 text-sm">Khối
              <select aria-label="Khối của đề" value={paperLabels.grade ?? ''}
                onChange={event => updateLabels({ grade: Number(event.target.value) || null })}>
                <option value="">Chưa chọn khối</option>
                {[10, 11, 12].map(n => <option key={n} value={n}>Khối {n}</option>)}
              </select>
            </label>
            <label className="grid min-w-0 gap-1 text-sm">Loại đề
              <select aria-label="Loại đề" value={paperLabels.category ?? ''}
                onChange={event => updateLabels({ category: event.target.value || null })}>
                <option value="">Chưa phân loại</option>
                {categories.map(value => <option key={value}>{value}</option>)}
              </select>
            </label>
          </fieldset>
          <div className={styles.controls}>
            <select aria-label="Chọn phần" value={active.part} onChange={event =>
              setIndex(questions.findIndex(q => q.part === Number(event.target.value)))}>
              {parts.map((part, i) => <option key={i} value={i}>
                Phần {i + 1} · {part.questions.every(q => q.type === part.questions[0].type) ? labels[part.questions[0].type] : 'Hỗn hợp'} · {part.questions.length} câu
              </option>)}
            </select>
            <TeacherReviewQuestionStrip currentIndex={index - start} completedLabel="Đã có đáp án"
              questions={parts[active.part].questions.map(q => ({ number: q.number, reviewed: q.has_answer }))}
              onSelect={j => setIndex(start + j)} />
          </div>
          {questions.some(q => q.classification?.issues.length) && <details className="my-2 text-sm text-amber-800">
            <summary className="cursor-pointer">Cần kiểm tra mã phân loại ({questions.filter(q => q.classification?.issues.length).length} câu)</summary>
            <div className="mt-2 flex max-h-28 flex-wrap gap-2 overflow-auto">
              {questions.map((q, i) => q.classification?.issues.length ?
                <button className="exam-button" key={i} onClick={() => setIndex(i)}>Phần {q.part + 1} · Câu {q.number}</button> : null)}
            </div>
          </details>}
          {source.kind === 'pdf' && <p className="exam-review-note">Bản xem trước PDF chỉ hiển thị phần đầu mỗi câu.</p>}
          <article className="exam-review-pdf-card" aria-live="polite" key={index}>
            <header className="exam-review-pdf-card-title">
              <h3>Câu {active.number}</h3><span className="exam-review-badge">{labels[active.type]}</span>
            </header>
            {active.classification && <div className="my-3 flex flex-wrap items-center gap-2">
              {active.classification.labels.map((label, i) =>
                <span key={i} className="exam-review-badge">{label}</span>)}
              {!!active.classification.issues.length && <p className="w-full text-sm text-amber-800">
                Câu {active.number} · {active.classification.issues.join(' · ')}
              </p>}
            </div>}
            <QuestionBody question={active} sourceId={source.source_file_id} />
          </article>
          <nav className={styles.navigation} aria-label="Chuyển câu">
            <button className="exam-button" disabled={!index} onClick={() => setIndex(index - 1)}>
              <ChevronLeft aria-hidden /> Câu trước
            </button>
            <button className="exam-button" disabled={index + 1 === questions.length} onClick={() => setIndex(index + 1)}>
              Câu sau <ChevronRight aria-hidden />
            </button>
          </nav>
        </div>
        <footer className="exam-review-footer">
          {error ? <p role="alert">{error}</p> : unknown ?
            <p>Chưa xác định được loại câu {unknown.number} ở phần {unknown.part + 1}.</p> :
            count < questions.length && <p className="exam-review-note">{questions.length - count} câu chưa đủ đáp án.</p>}
          <button className="exam-button exam-primary" disabled={saving || !!unknown} onClick={save}>
            <Save aria-hidden />{saving ? 'Đang lưu…' : 'Lưu đề'}
          </button>
        </footer>
      </section>}
  </div>
}

function QuestionBody({ question, sourceId }: { question: PreviewSection['questions'][number]; sourceId: number }) {
  const { content, excerpt } = question
  if (!content) return excerpt || 'Không trích được văn bản.'
  const choice = question.type === 'multiple_choice'
  return <>
    <div className="exam-review-pdf-card-copy"><TeacherDocxBlocks blocks={content.stem} sourceFileId={sourceId} /></div>
    {Object.keys(content.options).length > 0 && <div className={choice ? 'exam-review-pdf-card-options' : 'exam-review-pdf-card-statements'}>
      {Object.entries(content.options).map(([letter, blocks]) =>
        <div key={letter} className={choice ? 'exam-review-pdf-card-choice' : styles.statement}>
          <span>{letter}. <TeacherDocxBlocks blocks={blocks} sourceFileId={sourceId} /></span>
        </div>)}
    </div>}
  </>
}
