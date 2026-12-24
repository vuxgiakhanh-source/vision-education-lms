import { randomUuid } from '../../../../lib/randomUuid'
import { ChevronLeft, ChevronRight, Pencil, RotateCcw, Save } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { questionEditText, splitQuestionEdit } from '../../../../components/exams/ExamQuestionText'
import { MathFormula } from '../../../../lib/math'
import { TeacherDocxBlocks } from '../../../teacher/exams/imports/review/docx/components/TeacherDocxBlocks'
import type { DocxReviewBlock, UploadedExamSource } from '../../../teacher/exams/imports/services/sourceFileService'
import { practiceError, previewPractice, savePracticePreview, type PracticeLabels, type PracticeTextEdits, type PreviewSection } from '../services/studentPracticeService'
import { TeacherReviewQuestionStrip } from '../../../teacher/exams/imports/review/components/TeacherReviewQuestionStrip'
import examForm from '../../../teacher/exams/teacherExamFormClasses'
import examReview from '../../../teacher/exams/imports/review/components/teacherExamReviewClasses'
import styles from './studentPracticeUploadClasses'

const labels = { multiple_choice: 'Trắc nghiệm', true_false: 'Đúng / Sai', short_answer: 'Trả lời ngắn', unknown: 'Chưa rõ loại câu' }
type PreviewQuestion = PreviewSection['questions'][number] & { part: number; qid: string }

function fieldsOf(question: PreviewQuestion) {
  const content = question.content
  if (!content) return []
  return [['stem', 'Nội dung câu', content.stem] as const,
    ...Object.entries(content.options).map(([letter, blocks]) => [letter, `${question.type === 'true_false' ? 'Ý' : 'Phương án'} ${letter}`, blocks] as const)]
}

// Chỉ gửi những ô thật sự khác chữ trích từ Word; ô sửa rồi trả về như cũ coi như chưa sửa.
function changedEdits(questions: PreviewQuestion[], edits: PracticeTextEdits = {}) {
  const result: PracticeTextEdits = {}
  for (const question of questions) {
    const changed = Object.fromEntries(fieldsOf(question).flatMap(([id, , blocks]) => {
      const edit = edits[question.qid]?.[id]
      return edit !== undefined && edit.trim() !== questionEditText(blocks).trim() ? [[id, edit]] : []
    }))
    if (Object.keys(changed).length) result[question.qid] = changed
  }
  return result
}

export default function StudentPracticeUpload({ filename, source, onBack, onSaved }: {
  filename: string
  source: UploadedExamSource
  onBack: () => void
  onSaved: () => void
}) {
  const [sections, setSections] = useState<PreviewSection[]>()
  const [categories, setCategories] = useState<string[]>([])
  const [edits, setEdits] = useState<Record<number, PracticeLabels>>({})
  // Chữ em sửa theo từng đề, giữ nguyên khi chuyển câu, chuyển phần hoặc chuyển đề.
  const [texts, setTexts] = useState<Record<number, PracticeTextEdits>>({})
  const [editingKey, setEditingKey] = useState<string>()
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
  const questions: PreviewQuestion[] = parts.flatMap((section, part) => section.questions.map((q, j) => ({ ...q, part, qid: `${part + 1}.${j + 1}` })))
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
      await savePracticePreview(source, exam, title, key, paperLabels, changedEdits(questions, texts[exam]))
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
  // Ô sửa gắn với đúng một câu: chuyển câu hoặc đề thì tự đóng.
  const editing = !!active && editingKey === `${exam}:${active.qid}`
  const activeEdits = active ? texts[exam]?.[active.qid] ?? {} : {}
  const activeChanged = !!active && !!changedEdits([active], texts[exam])[active.qid]
  function setText(id: string, value: string | undefined) {
    if (!active) return
    setTexts(previous => {
      const next = { ...previous[exam]?.[active.qid] }
      if (value === undefined) delete next[id]
      else next[id] = value
      return { ...previous, [exam]: { ...previous[exam], [active.qid]: next } }
    })
  }

  const start = questions.findIndex(q => q.part === active?.part)
  const back = <button className="exam-button" disabled={saving} aria-label="Quay lại tải đề" onClick={onBack}>
    <ChevronLeft aria-hidden />
  </button>

  return <div id="teacher-exams-view" className={['teacher-reference-main', styles.preview, examForm.form, examReview.layout, examReview.review].join(' ')} data-exam-review="" data-student-exam-active="">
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
          {source.kind === 'pdf' && <p className="exam-review-note">Bản xem trước PDF chỉ hiển thị phần đầu mỗi câu.</p>}
          <article className="exam-review-pdf-card" aria-live="polite" key={index}>
            <header className="flex flex-wrap items-center justify-between gap-2">
              <div className="exam-review-pdf-card-title">
                <h3>Câu {active.number}</h3><span className="exam-review-badge">{labels[active.type]}</span>
                {activeChanged && <span className="rounded-full bg-[#eaf2ff] px-2.5 py-0.5 text-xs font-semibold text-[#254782]">Đã sửa chữ</span>}
              </div>
              {active.content && <div className="flex flex-wrap gap-2">
                {activeChanged && !editing && <button type="button" disabled={saving}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#d7e3f5] bg-white px-3 text-sm font-semibold text-[#5a6b85] hover:border-[#075dff] hover:text-[#075dff] disabled:opacity-50"
                  onClick={() => setTexts(previous => ({ ...previous, [exam]: { ...previous[exam], [active.qid]: {} } }))}>
                  <RotateCcw aria-hidden className="size-4" /> Bỏ sửa
                </button>}
                <button type="button" aria-expanded={editing} disabled={saving} onClick={() => setEditingKey(editing ? undefined : `${exam}:${active.qid}`)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#d7e3f5] bg-white px-3 text-sm font-semibold text-[#254782] hover:border-[#075dff] hover:text-[#075dff] aria-expanded:border-[#075dff] aria-expanded:bg-[#075dff] aria-expanded:text-white disabled:opacity-50">
                  <Pencil aria-hidden className="size-4" /> {editing ? 'Xong' : 'Sửa đề'}
                </button>
              </div>}
            </header>
            {/* Lỗi thẻ LMS là việc của cô; màn học sinh chỉ giữ nhãn phân loại đọc được. */}
            {!!active.classification?.labels.length && <div className="my-3 flex flex-wrap items-center gap-2">
              {active.classification.labels.map((label, i) =>
                <span key={i} className="exam-review-badge">{label}</span>)}
            </div>}
            {editing ? <div className="mt-3 grid gap-3">
              <p className="m-0 text-sm leading-relaxed text-[#5a6b85]">Em sửa lỗi chữ hoặc lỗi đề cho dễ đọc. Đáp án giữ nguyên.
                Công thức ghi trong <code className="rounded bg-[#eef3fb] px-1">$...$</code>; mốc như [[hình 1]] giữ chỗ cho hình, bảng của tệp Word.</p>
              {fieldsOf(active).map(([id, label, blocks]) => <label key={id} className="grid gap-1 text-sm font-semibold text-[#1f2f4d]">
                {label}
                <textarea value={activeEdits[id] ?? questionEditText(blocks)} maxLength={5000} disabled={saving}
                  rows={id === 'stem' ? 4 : 2} onChange={event => setText(id, event.target.value)}
                  className="w-full resize-y rounded-lg border border-[#d7e3f5] bg-white px-3 py-2 text-[0.95rem] font-normal leading-relaxed text-[#1f2f4d] outline-none focus:border-[#075dff] focus:ring-2 focus:ring-[#075dff]/15" />
              </label>)}
            </div> : <QuestionBody question={active} edits={activeEdits} sourceId={source.source_file_id} />}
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

function EditedBlocks({ blocks, edit, sourceId }: { blocks: DocxReviewBlock[]; edit?: string; sourceId: number }) {
  if (edit === undefined) return <TeacherDocxBlocks blocks={blocks} sourceFileId={sourceId} />
  const { parts, rest } = splitQuestionEdit(edit, blocks)
  return <>{parts.map((part, index) => {
    if (typeof part === 'string') return part
    if ('latex' in part) return <MathFormula key={index} latex={part.latex} className="exam-docx-math" />
    return <TeacherDocxBlocks key={index} blocks={[part.block]} sourceFileId={sourceId} />
  })}<TeacherDocxBlocks blocks={rest} sourceFileId={sourceId} /></>
}

function QuestionBody({ question, edits, sourceId }: { question: PreviewQuestion; edits: Record<string, string>; sourceId: number }) {
  const { content, excerpt } = question
  if (!content) return excerpt || 'Không trích được văn bản.'
  const choice = question.type === 'multiple_choice'
  return <>
    <div className="exam-review-pdf-card-copy whitespace-pre-line"><EditedBlocks blocks={content.stem} edit={edits.stem} sourceId={sourceId} /></div>
    {Object.keys(content.options).length > 0 && <div className={choice ? 'exam-review-pdf-card-options' : 'exam-review-pdf-card-statements'}>
      {Object.entries(content.options).map(([letter, blocks]) =>
        <div key={letter} className={choice ? 'exam-review-pdf-card-choice' : styles.statement}>
          <span>{letter}. <EditedBlocks blocks={blocks} edit={edits[letter]} sourceId={sourceId} /></span>
        </div>)}
    </div>}
  </>
}
