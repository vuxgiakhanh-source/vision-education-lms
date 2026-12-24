import { randomUuid } from '../../../lib/randomUuid'
import { useInputDialog } from '../../../components/useInputDialog'
import { StudentPaperLabelsDialog } from './components/StudentPaperLabelsDialog'
import { useLiveRevision } from '../../../lib/useLiveRevision'
import { useEffect, useId, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  ArrowDownUp, BookOpen, ClipboardCopy, Eye, ChartNoAxesCombined, Clock, ChartSpline, ChevronDown, ChevronLeft, ChevronRight,
  CirclePlus, CloudUpload, Shuffle, FileText, Layers, LayoutGrid, List, Play, RotateCcw, SlidersHorizontal, UserRound, X,
} from 'lucide-react'
import { searchText } from '../../../lib/text'
import { MathFormula } from '../../../lib/math'
import { questionEditText } from '../../../components/exams/ExamQuestionText'
import { folderIndex } from '../../../components/materials/folderIndex'
import { KnowledgeFilter, type KnowledgeNode } from '../../../components/KnowledgeFilter'
import { LearningLibrarySearch } from '../../../components/LearningLibrarySearch'
import { StudentRandomPractice } from './components/StudentRandomPractice'
import { StudentAddQuestion, StudentPracticeQuestion } from './components/StudentPracticeQuestion'
import { getWordPrompt, saveCollection, replaceCollection, removeCollection, getPracticeQuestions, getStudentPracticePapers, practiceError, removePracticePaper, startStudentPractice } from './services/studentPracticeService'
import type { SavedCollection, KnowledgeFolder, BankQuestion, StudentPracticePaper } from './types/studentPracticeTypes'
import styles from './studentPracticeClasses'


const sources = [
  { value: 'all', label: 'Tất cả' },
  { value: 'teacher', label: 'Của cô' },
  { value: 'student', label: 'Của em' },
] as const

export type PracticeSource = (typeof sources)[number]['value']
export type PracticeQuestionFilter = { grade?: number; lesson?: string; chapter?: string; type?: string; reviewWrong?: boolean }
type Owner = Exclude<PracticeSource, 'all'>
type PaperStatus = 'unattempted' | 'in-progress' | 'attempted'
type Entry = {
  id: string; title: string; owner: Owner; grade?: number; chapters: string[]; count: number;
  category?: string; type?: string; lesson?: string; bank?: BankQuestion; paperStatus?: PaperStatus
  durationMinutes?: number | null; paperId?: number; collection?: SavedCollection
}

const attemptFilters = [
  [{ value: 'all', label: 'Tất cả' }],
  [{ value: 'unattempted', label: 'Chưa làm' }, { value: 'attempted', label: 'Đã làm' }],
  [{ value: 'correct', label: 'Làm đúng' }, { value: 'incorrect', label: 'Làm sai' }],
] as const
type AttemptFilter = (typeof attemptFilters)[number][number]['value']
const formats = { multiple_choice: 'Trắc nghiệm', true_false: 'Đúng/Sai', short_answer: 'Trả lời ngắn' } as const

function questionBranch(entry: Entry) {
  return [entry.lesson, entry.type].filter(Boolean).join(' / ')
}

function QuestionPreview({ entry }: { entry: Entry }) {
  const content = entry.bank?.question.content
  if (!content) return entry.title

  const preview = content.edits.stem ?? questionEditText(content.stem)
  return preview.trim() ? preview.split(/(\$[^$]+\$)/g).map((part, index) =>
    part.startsWith('$') && part.endsWith('$') && part.length > 2
      ? <MathFormula key={index} latex={part.slice(1, -1)} />
      : part,
  ) : entry.title
}

function StudentBankFilter({ label, selected, choices, change }: {
  label: string
  selected: string[]
  choices: Record<string, string>
  change: (values: string[]) => void
}) {
  const picker = useRef<HTMLDetailsElement>(null)
  const summary = selected.length ? selected.map(key => choices[key]).join(', ') : label

  useEffect(() => {
    function closeOutside(event: PointerEvent) {
      const element = picker.current
      if (element?.open && event.target instanceof Node && !element.contains(event.target)) element.open = false
    }
    document.addEventListener('pointerdown', closeOutside)
    return () => document.removeEventListener('pointerdown', closeOutside)
  }, [])

  return <details ref={picker} className={styles.chapterPicker}
    onBlur={event => {
      if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false
    }}
    onKeyDown={event => {
      if (event.key === 'Escape') {
        event.currentTarget.open = false
        event.currentTarget.querySelector('summary')?.focus()
      }
    }}>
    <summary title={summary}><span>{summary}</span><ChevronDown size={16} aria-hidden="true" /></summary>
    <div className={styles.chapterOptions}>
      <label className={styles.chapterOption}>
        <input type="checkbox" checked={!selected.length} onChange={() => change([])} />{label}
      </label>
      {Object.entries(choices).map(([value, name]) => <label className={styles.chapterOption} key={value}>
        <input type="checkbox" checked={selected.includes(value)} onChange={event =>
          change(event.target.checked ? [...selected, value] : selected.filter(item => item !== value))
        } />{name}
      </label>)}
    </div>
  </details>
}

const comparisonLabels = { correct: 'Làm đúng', incorrect: 'Làm sai', pending: 'Chưa đối chiếu', unattempted: 'Chưa làm' }
const paperStatusLabels: Record<PaperStatus, string> = {
  unattempted: 'Chưa làm', 'in-progress': 'Đang làm', attempted: 'Đã làm',
}
const paperFilters = [{ value: 'all', label: 'Tất cả' }, ...Object.entries(paperStatusLabels).map(
  ([value, label]) => ({ value: value as PaperStatus, label }),
)] as const

const unclassified = 'Chưa phân loại'
// Nút chuyển chế độ trong nhóm nút (Kho đề / Ngân hàng câu hỏi, thẻ / danh sách).
const switcherButton = 'px-[1rem] py-[.52rem] rounded-[.8rem] font-semibold aria-pressed:text-[#0654df] aria-pressed:bg-[#e5efff]'

function paperEntry(paper: StudentPracticePaper): Entry {
  return {
    id: `paper-${paper.id}`, title: paper.title, owner: paper.owner ?? 'teacher', grade: paper.grade, chapters: paper.chapters ?? [], count: paper.question_count,
    category: paper.category ?? unclassified, durationMinutes: paper.duration_minutes, paperId: paper.id, paperStatus: paper.status,
  }
}

type PaperStart = { editSaved: (collection: SavedCollection) => void; removeSaved: (id: string) => void; startingId: number | null; start: (entry: Entry) => void; remove: (id: number) => void; editLabels: (entry: Entry) => void }

// Nút mở đề; null thì nơi gọi hiện nút xem chi tiết.
function paperAction(entry: Entry, className: string, { startingId, start, remove, removeSaved, editSaved, editLabels }: PaperStart) {
  if (entry.collection) {
    const collection = entry.collection
    const { id, status } = collection
    return <>
      <button className={className} disabled={startingId !== null} onClick={() => start(entry)}>
        <Play size={14} /> {status === 'in-progress' ? 'Tiếp tục' : status === 'attempted' ? 'Làm lại' : 'Luyện đề ghép'}
      </button>
      <button className="p-2 text-sm" onClick={() => editSaved(collection)}>Sửa đề</button>
      <button className="p-2 text-sm text-red-700" onClick={() => removeSaved(id)}>Xóa đề</button>
    </>
  }
  if (entry.paperId !== undefined) {
    const paperId = entry.paperId
    const action = entry.paperStatus === 'in-progress' ? 'Tiếp tục' : entry.paperStatus === 'attempted' ? 'Làm lại' : 'Làm bài'
    return <><button className={className} disabled={startingId !== null} onClick={() => start(entry)}>
      <Play size={14} aria-hidden="true" /> {startingId === paperId ? 'Đang mở…' : action}
    </button>
      {entry.owner === 'student' && <button className="p-2 text-sm" disabled={startingId !== null}
        onClick={() => editLabels(entry)}>Sửa phân loại</button>}
      {entry.owner === 'student' && <button className="p-2 text-sm text-red-700" disabled={startingId !== null}
        onClick={() => remove(paperId)}>Xóa đề</button>}
    </>
  }
  return null
}

function getAttemptStatus(entry: Entry) {
  return entry.bank?.status ?? 'unattempted'
}

function matchesAttempt(entry: Entry, filter: AttemptFilter) {
  if (filter === 'all') return true
  const status = getAttemptStatus(entry)
  return filter === 'attempted' ? status !== 'unattempted' : status === filter
}

type Filters = { query: string; source: PracticeSource; grade: number; chapters: string[]; categories: string[]; type: string; formats: string[]; difficulties: string[]; attempt: AttemptFilter; paperStatus: PaperStatus | 'all' }
const emptyFilters: Filters = { query: '', source: 'all', grade: 0, chapters: [], categories: [], type: '', formats: [], difficulties: [], attempt: 'all', paperStatus: 'all' }
type Sort = { field: 'title' | 'count'; ascending: boolean }
type Panel = { kind: 'random'; collection?: SavedCollection } | { kind: 'compose'; key: string } | { kind: 'duration'; entry: Entry } | { kind: 'add' } | { kind: 'entry'; entry: Entry } | { kind: 'practice'; entries: Entry[] }

const paperArtwork: Record<string, { color: string; Icon: typeof ChartSpline }> = {
  'Đạo hàm': { color: 'blue', Icon: ChartSpline },
  'Ứng dụng đạo hàm': { color: 'violet', Icon: ChartNoAxesCombined },
  'Hàm số': { color: 'mint', Icon: ChartSpline },
  'Hàm số lượng giác': { color: 'amber', Icon: ChartSpline },
  'Nguyên hàm': { color: 'rose', Icon: ChartNoAxesCombined },
}

function PaperCards({ entries, openEntry, paperStart }: { entries: Entry[]; openEntry: (entry: Entry) => void; paperStart: PaperStart }) {
  return (
    <ul className={styles.paperGrid} aria-label="Danh sách đề dạng thẻ">
      {entries.map(entry => {
        const artworkChapter = entry.chapters.includes('Nguyên hàm') ? 'Nguyên hàm' : entry.chapters[0]
        const { color, Icon } = paperArtwork[artworkChapter] ?? paperArtwork['Đạo hàm']
        const status = entry.paperStatus ?? 'unattempted'
        const OwnerIcon = entry.owner === 'teacher' ? BookOpen : UserRound
        return (
          <li key={entry.id} className={`${styles.libraryCard} ${styles.paperCard}`} data-color={color}>
            <div className={styles.paperArtwork} aria-hidden="true">
              <span className={styles.paperWorksheet}><Icon size={43} strokeWidth={1.45} /></span>
            </div>
            <div className={styles.paperBody}>
              <div className={styles.paperTags}>
                {entry.grade && <span>Khối {entry.grade}</span>}
                <span data-chapter>{entry.category}</span>
              </div>
              <h3>{entry.title}</h3>
              <div className={styles.paperMeta}>
                <span><OwnerIcon size={14} aria-hidden="true" /> {entry.owner === 'teacher' ? 'Của cô' : 'Của em'}</span>
                <span><FileText size={14} aria-hidden="true" /> {entry.count} câu</span>
                {!!entry.durationMinutes && <span><Clock size={14} aria-hidden="true" /> {entry.durationMinutes} phút</span>}
                <span className={styles.paperStatus} data-status={status}>{paperStatusLabels[status]}</span>
              </div>
              {paperAction(entry, `${styles.libraryOutline} ${styles.paperAction}`, paperStart)
                ?? <button className={`${styles.libraryOutline} ${styles.paperAction}`} onClick={() => openEntry(entry)}>Xem chi tiết</button>}
            </div>
          </li>
        )
      })}
    </ul>
  )
}

export function StudentPracticePrompt() {
  const [busy, setBusy] = useState(false)
  const [promptStatus, setPromptStatus] = useState('')
  const [manualPrompt, setManualPrompt] = useState('')

  async function copyPrompt() {
    setBusy(true)
    setPromptStatus('')
    let text: string
    try {
      text = await getWordPrompt()
    } catch {
      setPromptStatus('Chưa tải được danh mục của cô. Em thử lại nhé.')
      return
    } finally {
      setBusy(false)
    }
    setManualPrompt('')
    try {
      await navigator.clipboard.writeText(text)
      setPromptStatus('Đã sao chép vào clipboard')
    } catch {
      setManualPrompt(text)
      setPromptStatus('Trình duyệt chưa cho sao chép tự động. Em có thể sao chép đoạn bên dưới.')
    }
  }

  useEffect(() => {
    if (!promptStatus || manualPrompt) return
    const timer = window.setTimeout(() => setPromptStatus(''), 4500)
    return () => window.clearTimeout(timer)
  }, [promptStatus, manualPrompt])

  return <div className={styles.bannerPrompt}>
    <button type="button" className={styles.libraryOutline}
      disabled={busy} onClick={() => void copyPrompt()}>
      <ClipboardCopy size={16} aria-hidden="true" /> {busy ? 'Đang lấy…' : 'Lấy prompt'}
    </button>
    {promptStatus && <div className={styles.questionPromptStatus} role="status">
      {promptStatus}
      {manualPrompt && <>
        <textarea aria-label="Prompt chuẩn bị đề Word" className={styles.questionPromptText}
          readOnly value={manualPrompt} onFocus={event => event.currentTarget.select()} />
        <button type="button" onClick={() => { setManualPrompt(''); setPromptStatus('') }}>Đóng</button>
      </>}
    </div>}
  </div>
}

export function StudentPracticeLibrary({ initialSource, questionFilter, uploading, onUpload }: { uploading: boolean; onUpload: () => void; initialSource: PracticeSource; questionFilter?: PracticeQuestionFilter }) {
  const [questions, setQuestions] = useState(Boolean(questionFilter))
  const [filters, setFilters] = useState<Filters>({
    ...emptyFilters,
    source: initialSource,
    chapters: questionFilter?.chapter ? [questionFilter.chapter] : [],
    grade: questionFilter?.grade ?? 0,
    type: questionFilter?.type && questionFilter.lesson !== undefined
      ? JSON.stringify([questionFilter.chapter ?? '', questionFilter.lesson, questionFilter.type])
      : questionFilter?.type ?? '',
    attempt: questionFilter?.reviewWrong ? 'incorrect' : 'all',
  })
  const [sort, setSort] = useState<Sort>()
  const [paperView, setPaperView] = useState<'cards' | 'list'>('cards')
  const [showFilters, setShowFilters] = useState(false)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)
  const [selected, setSelected] = useState<string[]>([])
  // Đề ghép đang sửa: chọn lại câu rồi lưu thành đề mới thay bản cũ.
  const [replacing, setReplacing] = useState<SavedCollection | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [panel, setPanel] = useState<Panel>()
  const { confirmAction, inputDialog } = useInputDialog()
  const [labelling, setLabelling] = useState<Entry | null>(null)
  const needsBank = questions || panel?.kind === 'random'
  const [knowledge, setKnowledge] = useState<KnowledgeFolder[]>([])
  const [bank, setBank] = useState<Entry[]>()
  const [bankFailed, setBankFailed] = useState(false)
  const [bankRevision, setBankRevision] = useState(0)
  const live = useLiveRevision(true, 'practice', 'exams', 'personal', 'class_catalog', 'materials')
  const [index, setIndex] = useState(0)
  function refreshBank() {
    setPapers(undefined)
    setBankRevision(value => value + 1)
  }
  useEffect(() => {
    if (!needsBank) return
    const controller = new AbortController()
    getPracticeQuestions(controller.signal).then(({ nodes, questions: items }) => {
      if (controller.signal.aborted) return
      setKnowledge(nodes)
      setBank(items.map(item => ({
        id: `${item.paper_id}-${item.question.id}`, title: item.title, grade: item.grade, owner: item.owner,
        chapters: item.chapter ? [item.chapter] : [], type: item.exercise_type || (item.owner === 'student' && !item.lesson ? item.topic : ''), lesson: item.lesson, count: 1, bank: item,
      })))
      setBankFailed(false)
    }).catch(() => { if (!controller.signal.aborted) setBankFailed(true) })
    return () => controller.abort()
  }, [needsBank, bankRevision, live])
  const [papers, setPapers] = useState<Entry[]>()
  const [papersFailed, setPapersFailed] = useState(false)
  const [papersRevision, setPapersRevision] = useState(0)
  const [startingId, setStartingId] = useState<number | null>(null)
  const [startError, setStartError] = useState('')
  const router = useRouter()
  const dialog = useRef<HTMLDialogElement>(null)
  const filterId = useId()
  const showPaperCards = !questions && paperView === 'cards'

  /** Mở phòng luyện; đề đang có lượt dở thì máy chủ trả lại đúng lượt đó. */
  async function start(paperId: number, duration?: number) {
    setStartingId(paperId)
    setStartError('')
    try {
      const attempt = await startStudentPractice(paperId, duration)
      router.push(`/student-practice/attempts/${attempt.attempt_id}`)
    } catch (reason) {
      setStartingId(null)
      const status = practiceError(reason).status
      if (status === 422 && duration === undefined) {
        const entry = papers?.find(item => item.paperId === paperId)
        if (entry?.owner === 'student') {
          showPanel({ kind: 'duration', entry })
          return
        }
      }
      if (status === 404) {
        // Đề vừa tạm đóng (cô dùng lại cho kỳ thi): tải lại danh sách để đề biến mất.
        setStartError('Đề này đã bị xóa hoặc tạm đóng.')
        setPapers(undefined)
        setPapersRevision(value => value + 1)
      } else setStartError('Chưa mở được phòng luyện. Kiểm tra mạng rồi thử lại.')
    }
  }
  function reloadPapers() {
    setPapers(undefined)
    setPapersFailed(false)
    setPapersRevision(value => value + 1)
  }

  async function compose(title: string) {
    if (panel?.kind !== 'compose' || !title.trim() || saving) return
    const items = new Map(bank?.map(entry => [entry.id, entry.bank]))
    const pairs: [number, string][] = []
    for (const id of selected) {
      const item = items.get(id)
      if (!item) {
        setSaveError('Một câu đã rời ngân hàng. Hãy bỏ chọn và chọn lại.')
        return
      }
      pairs.push([item.paper_id, item.question.id])
    }
    setSaving(true)
    try {
      if (replacing) await replaceCollection(replacing.id, panel.key, title.trim(), pairs)
      else await saveCollection(panel.key, title.trim(), pairs)
      dialog.current?.close()
      setReplacing(null)
      setSelected([])
      setQuestions(false)
      updateFilters({ ...emptyFilters, source: 'student' })
      setSort(undefined)
      reloadPapers()
    } catch {
      setSaveError('Chưa lưu được đề. Kiểm tra kết nối và các câu đã chọn rồi thử lại.')
    } finally {
      setSaving(false)
    }
  }

  const paperStart: PaperStart = {
    editSaved(collection) {
      setReplacing(collection)
      setSelected(collection.questions.map(([paperId, questionId]) => `${paperId}-${questionId}`))
      switchMode(true)
    },
    editLabels: entry => setLabelling(entry),
    async removeSaved(id) {
      if (!await confirmAction('Xóa đề ghép và kết thúc lượt đang làm? Các lần đã hoàn thành vẫn có trong lịch sử.', 'Xóa đề ghép', true)) return
      try {
        await removeCollection(id)
        reloadPapers()
      } catch {
        setStartError('Chưa xóa được đề ghép. Hãy thử lại.')
      }
    },
    startingId,
    start(entry) {
      if (entry.collection) {
        setBank(undefined)
        showPanel({ kind: 'random', collection: entry.collection })
        return
      }
      if (!entry.durationMinutes && entry.paperStatus !== 'in-progress') showPanel({ kind: 'duration', entry })
      else if (entry.paperId) void start(entry.paperId)
    },
    async remove(id) {
      if (!await confirmAction('Xóa đề này? Câu hỏi và lịch sử tóm tắt vẫn được giữ. Lượt đang làm sẽ bị hủy.', 'Xóa đề', true)) return
      setStartError('')
      try {
        await removePracticePaper(id)
        reloadPapers()
      } catch {
        setStartError('Chưa xóa được đề. Hãy thử lại.')
      }
    },
  }

  // Giữ dữ liệu đang xem trong lúc cập nhật, chỉ tải đề khi mở Kho đề.
  const needPapers = !questions
  const papersLoading = needPapers && !papers && !papersFailed
  // Khung trạng thái đề của cô đã nói rõ lý do danh sách trống, không cần thêm dòng "không có đề phù hợp".
  const hideNoMatch = questions ? !bank : !papers?.length

  useEffect(() => {
    if (!needPapers) return
    const controller = new AbortController()
    getStudentPracticePapers(controller.signal)
      .then(({ grade, papers, collections = [] }) => {
        if (controller.signal.aborted) return
        const saved = collections.map((collection): Entry => ({
          id: 'collection-' + collection.id, title: collection.title, grade: collection.grade,
          count: collection.questions.length, owner: 'student', chapters: [], category: unclassified, paperStatus: collection.status, collection,
        }))
        const next = grade === null ? [] : [...saved, ...papers.map(paperEntry)]
        setPapers(next)
        const available = new Set(next.map(entry => entry.category))
        setFilters(old => old.categories.length
          ? { ...old, categories: old.categories.filter(name => available.has(name)) }
          : old)
        setPapersFailed(false)
      })
      .catch(() => { if (!controller.signal.aborted) setPapersFailed(true) })
    return () => controller.abort()
  }, [needPapers, papersRevision, live])

  const entries = (questions ? bank : papers) ?? []
  const gradeEntries = entries.filter(entry => !filters.grade || entry.grade === filters.grade)
  const categories = [...new Set((papers ?? []).map(entry => entry.category ?? unclassified))]
    .sort((a, b) => a.localeCompare(b, 'vi'))
  // Shared folders stay selectable even before their first question. Personal
  // labels are fallback options only and cannot rename a shared path.
  const paths = folderIndex(questions ? knowledge : []).paths
  const byName = new Map<string, string>()
  const chapterNodes: KnowledgeNode[] = []
  const groups = new Map<string, string>()
  const branchNodes = new Map<string, KnowledgeNode>()
  const selectedChapter = filters.chapters[0]
  const selectedPath = paths.get(selectedChapter)
  const chapterEntries = gradeEntries.filter(entry => {
    if (!questions) return !filters.categories.length || filters.categories.includes(entry.category ?? unclassified)
    if (selectedPath) return entry.grade === Number(selectedPath[0].parent) && entry.chapters[0] === selectedPath[0].name
    return !selectedChapter || entry.chapters[0] === selectedChapter
  })
  const chapterGroups = new Map<string, string>()
  for (const [id, path] of paths) {
    const [chapter, lesson] = path
    if (filters.grade && Number(chapter.parent) !== filters.grade) continue
    const grade = 'grade:' + chapter.parent
    const label = 'Khối ' + chapter.parent
    byName.set(JSON.stringify([Number(chapter.parent), ...path.map(n => n.name)]), id)
    if (!lesson) {
      chapterGroups.set(grade, label)
      chapterNodes.push({ id, parent: grade, name: chapter.name, label: label + ' / ' + chapter.name, ancestorIds: [] })
      continue
    }
    if (selectedChapter && selectedChapter !== chapter.id && selectedChapter !== chapter.name) continue
    groups.set(chapter.id, (filters.grade ? '' : label + ' / ') + chapter.name)
    const node = path[path.length - 1]
    branchNodes.set(id, {
      id, parent: node.parent, name: node.name, label: [label, ...path.map(n => n.name)].join(' / '),
      ancestorIds: path.slice(1, -1).map(n => n.id),
    })
  }
  const personal = new Set<string>()
  for (const entry of questions ? gradeEntries : []) {
    const chapter = entry.chapters[0]
    if (!chapter || byName.has(JSON.stringify([entry.grade, chapter])) || personal.has(chapter)) continue
    personal.add(chapter)
    chapterGroups.set('other', 'Phân loại khác')
    chapterNodes.push({ id: chapter, parent: 'other', name: chapter, label: chapter, ancestorIds: [] })
  }
  for (const entry of questions ? chapterEntries : []) {
    if (entry.bank?.shared_classification || !entry.type) continue
    const chapter = entry.chapters[0] ?? ''
    const root = byName.get(JSON.stringify([entry.grade, chapter])) ?? 'chapter:' + chapter
    if (!groups.has(root)) groups.set(root, chapter || 'Chưa có chương')
    const id = JSON.stringify([chapter, '', entry.type])
    branchNodes.set(id, { id, parent: root, name: entry.type, label: [chapter, entry.type].filter(Boolean).join(' / '), ancestorIds: [] })
  }
  const selectedBranch = paths.get(filters.type)
  function matchesBranch(entry: Entry) {
    if (!filters.type) return true
    if (selectedBranch) {
      const [chapter, lesson, type] = selectedBranch
      return Number(chapter.parent) === entry.grade && chapter.name === entry.chapters[0] &&
        lesson?.name === entry.lesson && (!type || type.name === entry.type)
    }
    return questionBranch(entry) === filters.type || entry.type === filters.type ||
      JSON.stringify([entry.chapters[0] ?? '', entry.lesson ?? '', entry.type]) === filters.type
  }
  const difficulties = ['Nhận biết', 'Thông hiểu', 'Vận dụng', 'Vận dụng cao']
  const query = searchText(filters.query)
  const results = chapterEntries.filter(entry =>
    (filters.source === 'all' || entry.owner === filters.source) &&
    matchesBranch(entry) &&
    (!questions || ((!filters.formats.length || filters.formats.includes(entry.bank?.question.type ?? '')) &&
      (!filters.difficulties.length || filters.difficulties.includes(entry.bank?.difficulty ?? '')))) &&
    (questions ? matchesAttempt(entry, filters.attempt) : filters.paperStatus === 'all' || (entry.paperStatus ?? 'unattempted') === filters.paperStatus) &&
    searchText([entry.title, questions ? entry.chapters[0] : entry.category, entry.lesson, entry.type, entry.bank?.topic].join(' ')).includes(query),
  )
  if (sort) results.sort((first, second) => {
    const order = sort.field === 'title' ? first.title.localeCompare(second.title, 'vi') : first.count - second.count
    return sort.ascending ? order : -order
  })
  const pageCount = Math.max(1, Math.ceil(results.length / pageSize))
  const currentPage = Math.min(page, pageCount)
  const offset = (currentPage - 1) * pageSize
  const visible = questions ? results : results.slice(offset, offset + pageSize)
  const noun = questions ? 'câu hỏi' : 'đề'

  function updateFilters(patch: Partial<Filters>) {
    setFilters({ ...filters, ...patch })
    setPage(1)
  }

  function switchMode(next: boolean) {
    if (next === questions) return
    setQuestions(next)
    updateFilters({ ...emptyFilters, source: filters.source })
    setSort(undefined)
  }

  function changeSort(field: Sort['field']) {
    setSort({ field, ascending: sort?.field === field ? !sort.ascending : true })
    setPage(1)
  }

  function showPanel(next: Panel) {
    setIndex(0)
    setPanel(next)
  }

  useEffect(() => {
    if (!panel) return
    // A grade change may revoke an open question or a paper awaiting a duration.
    const removed = (entry: Entry) => {
      const entries = entry.bank ? bank : papers
      return entries !== undefined && !entries.some(item => item.id === entry.id)
    }
    if ((panel.kind === 'practice' && panel.entries.some(removed))
        || ((panel.kind === 'duration' || panel.kind === 'entry') && removed(panel.entry))) {
      dialog.current?.close()
      return
    }
    if (!dialog.current?.open) dialog.current?.showModal()
  }, [panel, bank, papers])

  const question = panel?.kind === 'entry' ? panel.entry.bank : panel?.kind === 'practice' ? panel.entries[index]?.bank : undefined


  return (
    <div className={styles.library} data-mode={questions ? 'questions' : 'papers'} aria-label="Kho đề và câu hỏi">
      {inputDialog}
      {labelling?.paperId !== undefined && <StudentPaperLabelsDialog paperId={labelling.paperId} title={labelling.title}
        current={{ grade: labelling.grade ?? null, category: labelling.category === unclassified ? null : labelling.category ?? null }}
        onClose={() => setLabelling(null)} onSaved={() => { setLabelling(null); reloadPapers() }} />}
      <div className={styles.libraryToolbar}>
        <div className={styles.libraryModes} role="group" aria-label="Loại nội dung">
          <button className={switcherButton} aria-pressed={!questions} onClick={() => switchMode(false)}><FileText size={17} aria-hidden="true" /> Kho đề</button>
          <button className={switcherButton} aria-pressed={questions} onClick={() => switchMode(true)}><Layers size={17} aria-hidden="true" /> Ngân hàng câu hỏi</button>
        </div>
        {questions && <div className={styles.questionToolbar}>
          <LearningLibrarySearch className={styles.librarySearch} label="Tìm câu hỏi" value={filters.query}
            placeholder="Tìm nội dung câu hỏi…" onChange={query => updateFilters({ query })} />
          <button type="button" className={styles.libraryPrimary} onClick={() => showPanel({ kind: 'add' })}>
            <CirclePlus size={18} aria-hidden="true" /> Thêm câu hỏi
          </button>
        </div>}
        {!questions && <div className={styles.paperControls}>
          <p className={styles.paperCount} aria-live="polite">{papersLoading ? 'Đang tải…' : `${results.length} đề`}</p>
          <LearningLibrarySearch className={styles.librarySearch} label="Tìm đề" value={filters.query} placeholder="Tìm đề…" onChange={query => updateFilters({ query })} />
          <div className={styles.paperControlsActions}>
            <select className={styles.librarySelect} aria-label="Sắp xếp đề" value={sort ? `${sort.field}-${sort.ascending ? 'asc' : 'desc'}` : ''}
              onChange={event => {
                const [field, direction] = event.target.value.split('-')
                setSort(field === 'title' || field === 'count' ? { field, ascending: direction === 'asc' } : undefined)
                setPage(1)
              }}>
              <option value="">Mặc định</option>
              <option value="title-asc">Tên đề A–Z</option>
              <option value="title-desc">Tên đề Z–A</option>
              <option value="count-asc">Ít câu trước</option>
              <option value="count-desc">Nhiều câu trước</option>
            </select>
            <div className={styles.libraryModes} role="group" aria-label="Cách hiển thị đề">
              <button className={`${switcherButton} ${styles.paperViewButton}`} aria-label="Dạng thẻ" aria-pressed={showPaperCards} onClick={() => setPaperView('cards')}><LayoutGrid size={17} aria-hidden="true" /></button>
              <button className={`${switcherButton} ${styles.paperViewButton}`} aria-label="Dạng danh sách" aria-pressed={!showPaperCards} onClick={() => setPaperView('list')}><List size={18} aria-hidden="true" /></button>
            </div>
          </div>
        </div>}
        {!questions && <button className={styles.libraryPrimary} disabled={uploading} onClick={onUpload}>
          <CloudUpload size={19} aria-hidden="true" /> {uploading ? 'Đang tải đề…' : 'Tải đề lên'}
        </button>}
      </div>
      <aside className={`${styles.libraryCard} ${styles.libraryFilter}`} aria-label="Bộ lọc kho">
        <header className={styles.libraryFilterHead}>
          <h2><span><SlidersHorizontal size={16} aria-hidden="true" /></span> Bộ lọc</h2>
          <button className={styles.libraryFilterToggle} aria-expanded={showFilters} aria-controls={filterId} onClick={() => setShowFilters(!showFilters)}>
            <SlidersHorizontal size={16} aria-hidden="true" /> Bộ lọc <ChevronDown size={15} aria-hidden="true" />
          </button>
          <button className={styles.libraryReset} onClick={() => { updateFilters(emptyFilters); setSort(undefined) }}>
            <RotateCcw size={14} aria-hidden="true" /> Đặt lại
          </button>
        </header>
        <div id={filterId} className={styles.libraryFilterFields} data-expanded={showFilters}>
          <fieldset className={styles.filterGroup}>
            <legend>Khối lớp</legend>
            <div className={styles.filterOptions} data-columns="four">
              {[0, 10, 11, 12].map(grade => <button key={grade} className={styles.filterChip}
                aria-label={grade ? `Khối ${grade}` : 'Tất cả khối'} aria-pressed={filters.grade === grade}
                onClick={() => updateFilters({ grade, chapters: [], type: '' })}>{grade || 'Tất cả'}</button>)}
            </div>
          </fieldset>
          {questions ? <>
            <fieldset className={styles.filterGroup}>
              <legend>Chương</legend>
              <KnowledgeFilter label="Chương" searchLabel="Tìm chương" clearLabel="Mọi chương"
                groups={[...chapterGroups].map(([id, label]) => ({ id, label }))}
                value={byName.get(JSON.stringify([filters.grade, selectedChapter])) ?? selectedChapter ?? ''}
                options={chapterNodes} change={chapter => updateFilters({ chapters: chapter ? [chapter] : [], type: '' })} />
            </fieldset>
            <fieldset className={styles.filterGroup}>
              <legend>Bài / Dạng bài</legend>
              <KnowledgeFilter label="Bài / Dạng bài" searchLabel="Tìm bài hoặc dạng" clearLabel="Mọi bài và dạng"
                groups={[...groups].map(([id, label]) => ({ id, label }))}
                options={[...branchNodes.values()]} value={branchNodes.has(filters.type) ? filters.type :
                  [...branchNodes.keys()].find(id => JSON.stringify(paths.get(id)?.map(node => node.name)) === filters.type) ?? filters.type} change={type => updateFilters({ type })} />
            </fieldset>
            <fieldset className={styles.filterGroup}>
              <legend>Mức độ</legend>
              <StudentBankFilter label="Mọi mức độ" selected={filters.difficulties}
                choices={Object.fromEntries(difficulties.map(level => [level, level]))}
                change={difficulties => updateFilters({ difficulties })} />
            </fieldset>
            <fieldset className={styles.filterGroup}>
              <legend>Hình thức</legend>
              <StudentBankFilter label="Mọi hình thức" selected={filters.formats} choices={formats}
                change={formats => updateFilters({ formats })} />
            </fieldset>
          </> : <fieldset className={styles.filterGroup}>
            <legend>Loại đề</legend>
            <StudentBankFilter label="Tất cả loại đề" selected={filters.categories}
              choices={Object.fromEntries(categories.map(name => [name, name]))}
              change={categories => updateFilters({ categories })} />
          </fieldset>}
          <fieldset className={styles.filterGroup}>
            <legend>{questions ? 'Nguồn câu hỏi' : 'Nguồn đề'}</legend>
            <div className={styles.filterOptions} data-columns="three">
              {sources.map(({ value, label }) => <button key={value} className={styles.filterChip}
                aria-pressed={filters.source === value} onClick={() => updateFilters({ source: value })}>{label}</button>)}
            </div>
          </fieldset>
          <fieldset className={styles.filterGroup}>
            <legend>Trạng thái làm bài</legend>
            {questions ? <div className={styles.attemptRows}>
              {attemptFilters.map(row => <div key={row[0].value} className={styles.filterOptions}
                data-columns={row.length === 1 ? 'one' : 'two'}>
                {row.map(({ value, label }) => <button key={value} className={styles.filterChip}
                  data-status={value} aria-pressed={filters.attempt === value}
                  onClick={() => updateFilters({ attempt: value })}>{label}</button>)}
              </div>)}
            </div> : <div className={styles.filterOptions} data-columns="two">
              {paperFilters.map(({ value, label }) => <button key={value} className={styles.filterChip}
                aria-pressed={filters.paperStatus === value} onClick={() => updateFilters({ paperStatus: value })}>{label}</button>)}
            </div>}
          </fieldset>
        </div>
      </aside>

      <div className={styles.libraryMain}>
        {questions && bankFailed && <p role="alert">Chưa tải được câu hỏi. <button onClick={refreshBank}>Thử lại</button></p>}
        {questions && !bank && !bankFailed && <p role="status">Đang tải câu hỏi…</p>}
        {!questions && startError && <p className={`${styles.libraryCard} p-4 text-[#8f3722]`} role="alert">{startError}</p>}
        {!questions && (papersFailed
          ? <p className={`${styles.libraryCard} p-4 text-[#526885]`} role="alert">Không tải được danh sách đề.{' '}
            <button className="font-bold text-[#094bc7] underline" onClick={() => { setPapersFailed(false); setPapersRevision(value => value + 1) }}>Thử lại</button>
          </p>
          : !papers ? <p className={`${styles.libraryCard} p-4 text-[#526885]`} role="status">Đang tải danh sách đề…</p>
            : !papers.length && <p className={`${styles.libraryCard} p-4 text-[#526885]`}>
              Chưa có đề để luyện. Em có thể tải lên đề Word (.docx).
            </p>)}

        <div className={showPaperCards ? styles.paperResults : `${styles.libraryCard} ${styles.libraryResults}`}>
          {questions && <header className={styles.librarySummary}>
            <h2 className="flex items-center gap-2" aria-live="polite">
              <Layers size={20} aria-hidden="true" /> Danh sách câu hỏi ({results.length})
            </h2>
            {selected.length > 0 && <button className="text-sm text-red-700" onClick={() => { setSelected([]); setReplacing(null) }}>
              {replacing ? 'Hủy sửa đề' : 'Bỏ chọn'}</button>}
            <button className={styles.libraryPrimary} disabled={!selected.length || bankFailed} onClick={() => {
              setSaveError('')
              showPanel({ kind: 'compose', key: randomUuid() })
            }}>{replacing ? 'Lưu đề đã sửa' : 'Ghép đề'} {selected.length > 0 && ('(' + selected.length + ')')}</button>
            <button className={styles.libraryOutline} disabled={!bank || bankFailed} onClick={() => showPanel({ kind: 'random' })}>
              <Shuffle size={16} aria-hidden="true" /> Luyện ngẫu nhiên
            </button>
            {(filters.type || filters.attempt === 'incorrect') && !!results.length && <button className={styles.libraryOutline} onClick={() => showPanel({ kind: 'practice', entries: results })}>
              <Play size={14} aria-hidden="true" /> {filters.type ? 'Luyện dạng này' : 'Ôn câu sai'}
            </button>}
          </header>}
          {showPaperCards ? (
            visible.length ? <PaperCards entries={visible} openEntry={entry => showPanel({ kind: 'entry', entry })} paperStart={paperStart} /> :
              !hideNoMatch && <p className={`${styles.libraryCard} p-5 text-center text-[#526885]`}>Không có đề phù hợp với bộ lọc.</p>
          ) : <div className={questions ? styles.questionRows : undefined} tabIndex={questions ? 0 : undefined}
            role={questions ? 'region' : undefined} aria-label={questions ? 'Danh sách câu hỏi có thể cuộn' : undefined}>
            <table className={styles.libraryTable} aria-label={questions ? 'Danh sách câu hỏi' : 'Danh sách đề'}>
            <thead><tr>
              {questions && <th scope="col"><span className="sr-only">Chọn câu</span></th>}
              <th scope="col" aria-sort={sort?.field === 'title' ? (sort.ascending ? 'ascending' : 'descending') : undefined}>
                <button onClick={() => changeSort('title')}>{questions ? 'Câu hỏi' : 'Tên đề'} <ArrowDownUp size={13} aria-hidden="true" /></button>
              </th>
              <th scope="col">Nguồn</th>
              {questions && <><th scope="col">Phân loại</th><th scope="col">Mức độ</th><th scope="col">Trạng thái</th></>}
              {!questions && <><th scope="col" aria-sort={sort?.field === 'count' ? (sort.ascending ? 'ascending' : 'descending') : undefined}>
                <button onClick={() => changeSort('count')}>Số câu <ArrowDownUp size={13} aria-hidden="true" /></button>
              </th><th scope="col">Trạng thái</th></>}
              <th scope="col">Thao tác</th>
            </tr></thead>
            <tbody>
              {visible.map(entry => <tr key={entry.id}>
                {questions && <td><input type="checkbox" className="size-4 cursor-pointer accent-blue-600"
                  aria-label={'Chọn câu ' + entry.title} checked={selected.includes(entry.id)}
                  onChange={event => setSelected(event.target.checked
                    ? [...selected, entry.id] : selected.filter(id => id !== entry.id))} /></td>}
                {questions ? <td className={styles.questionTitle}><button type="button"
                  onClick={() => showPanel({ kind: 'entry', entry })} title={entry.title}><QuestionPreview entry={entry} /></button></td>
                  : <td><div className={styles.libraryEntry}>
                  <span className={styles.symbol}><FileText size={19} aria-hidden="true" /></span>
                  <div className="min-w-0"><strong>{entry.title}</strong>
                    <div className="text-xs text-slate-600 break-words">{entry.grade && `Khối ${entry.grade} · `}{entry.category}</div>
                  </div>
                </div></td>}
                <td><span className={styles.libraryBadge} data-owner={entry.owner}>
                  {entry.owner === 'teacher' ? <><BookOpen size={15} aria-hidden="true" /> Của cô</> : <><UserRound size={15} aria-hidden="true" /> Của em</>}
                </span></td>
                {questions && <>
                  <td><div className={styles.questionBadges}>
                    <span>Khối {entry.grade}</span>
                    {questionBranch(entry) && <span title={questionBranch(entry)}>{questionBranch(entry)}</span>}
                  </div></td>
                  <td><span className={styles.questionLevel}>{entry.bank?.difficulty || '—'}</span></td>
                  <td>{comparisonLabels[getAttemptStatus(entry)]}</td>
                </>}
                {!questions && <><td>{entry.count} câu{entry.durationMinutes ? ` · ${entry.durationMinutes} phút` : ''}</td><td>
                  <span className={styles.paperStatus} data-status={entry.paperStatus ?? 'unattempted'}>
                    {paperStatusLabels[entry.paperStatus ?? 'unattempted']}
                  </span>
                </td></>}
                <td>{paperAction(entry, styles.libraryOutline, paperStart) ??
                  <button className={styles.libraryOutline} onClick={() => showPanel({ kind: 'entry', entry })}>{questions ? <><Eye size={15} aria-hidden="true" /> Luyện câu</> : 'Chi tiết'}</button>}
                </td>
              </tr>)}
              {!visible.length && !hideNoMatch && <tr><td colSpan={questions ? 7 : 5} className="text-center text-[#526885]">Không có {noun} phù hợp với bộ lọc.</td></tr>}
            </tbody>
          </table></div>}
          {!questions && <footer className={styles.libraryFooter}>
            <span>{results.length ? `Hiển thị ${offset + 1}–${offset + visible.length} trong ${results.length} ${noun}` : `0 ${noun}`}</span>
            <div className="flex flex-wrap items-center gap-2" aria-label="Phân trang">
              <select className={styles.librarySelect} aria-label="Số mục mỗi trang" value={pageSize} onChange={event => { setPageSize(Number(event.target.value)); setPage(1) }}>
                {[5, 10, 20].map(size => <option key={size} value={size}>{size} / trang</option>)}
              </select>
              <button className={styles.libraryPage} aria-label="Trang trước" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}><ChevronLeft size={17} aria-hidden="true" /></button>
              <span className={styles.libraryPage} aria-current="page" aria-label={`Trang ${currentPage}`}>{currentPage}</span>
              <button className={styles.libraryPage} aria-label="Trang sau" disabled={currentPage === pageCount} onClick={() => setPage(currentPage + 1)}><ChevronRight size={17} aria-hidden="true" /></button>
            </div>
          </footer>}
        </div>

      </div>

      <dialog ref={dialog} className={styles.libraryDialog} style={question || panel?.kind === 'random' ? { width: 'min(54rem, 96vw)' } : undefined} aria-labelledby="practice-library-dialog-title" onClose={() => setPanel(undefined)}>
        <header className="mb-4 flex items-start justify-between gap-3">
          <h2 id="practice-library-dialog-title" className="text-lg font-extrabold">
            {panel?.kind === 'compose' ? 'Ghép đề cá nhân' : panel?.kind === 'random' ? panel.collection?.title ?? 'Luyện ngẫu nhiên' : panel?.kind === 'duration' ? 'Thời lượng luyện tập' : panel?.kind === 'add' ? 'Thêm câu hỏi' : panel?.kind === 'practice' ? `Câu ${index + 1}/${panel.entries.length}` : 'Luyện câu hỏi'}
          </h2>
          <button aria-label="Đóng" className={styles.libraryPage} onClick={() => dialog.current?.close()}><X size={17} aria-hidden="true" /></button>
        </header>
        {panel?.kind === 'compose' && <form className="grid gap-4" onSubmit={event => {
          event.preventDefault()
          void compose(String(new FormData(event.currentTarget).get('title')))
        }}>
          <label className="grid gap-2">Tên đề
            <input className={styles.librarySelect} name="title" required maxLength={120} pattern=".*\S.*"
              defaultValue={replacing?.title ?? 'Đề tự luyện ' + new Date().toLocaleDateString('vi-VN')} />
          </label>
          <p>{selected.length} câu theo thứ tự đã chọn. {replacing
            ? 'Đề đã sửa thay bản cũ trong Kho đề → Của em. Các lần đã luyện vẫn giữ trong lịch sử.'
            : 'Đề sẽ lưu trong Kho đề → Của em.'}</p>
          {saveError && <p role="alert">{saveError}</p>}
          <button className={styles.libraryPrimary} disabled={saving}>{saving ? 'Đang lưu…' : 'Lưu vào kho'}</button>
        </form>}
        {panel?.kind === 'random' && (bankFailed ? <button onClick={refreshBank}>Tải lại câu hỏi</button>
          : !bank ? <p>Đang tải câu hỏi…</p> : <StudentRandomPractice collection={panel.collection}
          questions={(bank ?? []).flatMap(entry => entry.bank ? [entry.bank] : [])}
          pool={results.flatMap(entry => entry.bank ? [entry.bank] : [])}
          refresh={refreshBank} close={() => dialog.current?.close()} />)}
        {panel?.kind === 'duration' && <form className="grid gap-4" onSubmit={event => {
          event.preventDefault()
          dialog.current?.close()
          if (panel.entry.paperId) void start(panel.entry.paperId, Number(new FormData(event.currentTarget).get('minutes')))
        }}>
          <strong>{panel.entry.title}</strong>
          <label>Thời gian (phút)
            <input className={styles.librarySelect} name="minutes" type="number" min={1} max={1440} defaultValue={45} required />
          </label>
          <button className={styles.libraryPrimary}>Bắt đầu</button>
        </form>}
        {panel?.kind === 'add' && <StudentAddQuestion onSaved={() => {
          updateFilters({ ...emptyFilters, source: 'student' })
          refreshBank()
          dialog.current?.close()
        }} />}
        {question && <StudentPracticeQuestion key={`${question.paper_id}:${question.question.id}`}
          item={question} refresh={refreshBank} close={() => dialog.current?.close()} />}
        {panel?.kind === 'practice' && <div className="mt-3 flex justify-between">
          <button className={styles.libraryOutline} disabled={!index} onClick={() => setIndex(index - 1)}>Câu trước</button>
          <button className={styles.libraryPrimary} onClick={() => {
            if (index + 1 < panel.entries.length) setIndex(index + 1)
            else dialog.current?.close()
          }}>{index + 1 < panel.entries.length ? 'Câu sau' : 'Hoàn thành'}</button>
        </div>}
      </dialog>
    </div>
  )
}
