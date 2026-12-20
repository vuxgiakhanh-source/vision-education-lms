import { useLiveRevision } from '../../../lib/useLiveRevision'
import { useEffect, useId, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  ArrowDownUp, BookOpen, ChartNoAxesCombined, Clock, ChartSpline, ChevronDown, ChevronLeft, ChevronRight,
  CirclePlus, CloudUpload, FileText, Layers, LayoutGrid, List, Play, RotateCcw, SlidersHorizontal, UserRound, X,
} from 'lucide-react'
import { searchText } from '../../../lib/text'
import controls from '../../../components/LearningLibrary.module.css'
import { LearningLibrarySearch } from '../../../components/LearningLibrarySearch'
import { StudentAddQuestion, StudentPracticeQuestion } from './components/StudentPracticeQuestion'
import { getPracticeQuestions, getStudentPracticePapers, practiceError, removePracticePaper, startStudentPractice } from './services/studentPracticeService'
import type { BankQuestion, StudentPracticePaper } from './types/studentPracticeTypes'
import styles from './StudentPractice.module.css'


const sources = [
  { value: 'all', label: 'Tất cả', Icon: LayoutGrid },
  { value: 'teacher', label: 'Của cô', Icon: BookOpen },
  { value: 'student', label: 'Của em', Icon: UserRound },
] as const

export type PracticeSource = (typeof sources)[number]['value']
export type PracticeQuestionFilter = { chapter?: string; type?: string; reviewWrong?: boolean }
type Owner = Exclude<PracticeSource, 'all'>
type PaperStatus = 'unattempted' | 'in-progress' | 'attempted'
type Entry = {
  id: string; title: string; owner: Owner; grade: number; chapters: string[]; count: number;
  type?: string; bank?: BankQuestion; paperStatus?: PaperStatus
  durationMinutes?: number | null; paperId?: number
}

const attemptFilters = [
  { value: 'all', label: 'Tất cả' },
  { value: 'unattempted', label: 'Chưa làm' },
  { value: 'attempted', label: 'Đã làm' },
  { value: 'correct', label: 'Làm đúng' },
  { value: 'incorrect', label: 'Làm sai' },
] as const
type AttemptFilter = (typeof attemptFilters)[number]['value']
const comparisonLabels = { correct: 'Làm đúng', incorrect: 'Làm sai', pending: 'Chưa đối chiếu', unattempted: 'Chưa làm' }
const paperStatusLabels: Record<PaperStatus, string> = {
  unattempted: 'Chưa làm', 'in-progress': 'Đang làm', attempted: 'Đã làm',
}
const paperFilters = [{ value: 'all', label: 'Tất cả' }, ...Object.entries(paperStatusLabels).map(
  ([value, label]) => ({ value: value as PaperStatus, label }),
)] as const

function paperEntry(paper: StudentPracticePaper, grade: number): Entry {
  return {
    id: `paper-${paper.id}`, title: paper.title, owner: paper.owner ?? 'teacher', grade, chapters: paper.chapters ?? [], count: paper.question_count,
    durationMinutes: paper.duration_minutes, paperId: paper.id, paperStatus: paper.status,
  }
}

type PaperStart = { startingId: number | null; start: (entry: Entry) => void; remove: (id: number) => void }

// Nút mở đề; null thì nơi gọi hiện nút xem chi tiết.
function paperAction(entry: Entry, className: string, { startingId, start, remove }: PaperStart) {
  if (entry.paperId !== undefined) {
    const paperId = entry.paperId
    const action = entry.paperStatus === 'in-progress' ? 'Tiếp tục' : entry.paperStatus === 'attempted' ? 'Làm lại' : 'Làm bài'
    return <><button className={className} disabled={startingId !== null} onClick={() => start(entry)}>
      <Play size={14} aria-hidden="true" /> {startingId === paperId ? 'Đang mở…' : action}
    </button>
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

type Filters = { query: string; source: PracticeSource; grade: number; chapters: string[]; type: string; attempt: AttemptFilter; paperStatus: PaperStatus | 'all' }
const emptyFilters: Filters = { query: '', source: 'all', grade: 0, chapters: [], type: '', attempt: 'all', paperStatus: 'all' }
type Sort = { field: 'title' | 'count'; ascending: boolean }
type Panel = { kind: 'duration'; entry: Entry } | { kind: 'add' } | { kind: 'entry'; entry: Entry } | { kind: 'practice'; entries: Entry[] }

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
                <span>Khối {entry.grade}</span>
                {!!entry.chapters.length && <span data-chapter>{entry.chapters.length > 1 ? 'Tổng hợp' : entry.chapters[0]}</span>}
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

export function StudentPracticeLibrary({ initialSource, questionFilter, uploading, onUpload }: { uploading: boolean; onUpload: () => void; initialSource: PracticeSource; questionFilter?: PracticeQuestionFilter }) {
  const [questions, setQuestions] = useState(Boolean(questionFilter))
  const [filters, setFilters] = useState<Filters>({
    ...emptyFilters,
    source: initialSource,
    chapters: questionFilter?.chapter ? [questionFilter.chapter] : [],
    type: questionFilter?.type ?? '',
    attempt: questionFilter?.reviewWrong ? 'incorrect' : 'all',
  })
  const [sort, setSort] = useState<Sort>()
  const [paperView, setPaperView] = useState<'cards' | 'list'>('cards')
  const [showFilters, setShowFilters] = useState(false)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)
  const [bank, setBank] = useState<Entry[]>()
  const [bankFailed, setBankFailed] = useState(false)
  const [bankRevision, setBankRevision] = useState(0)
  const live = useLiveRevision(true, 'practice', 'exams')
  const [index, setIndex] = useState(0)
  function refreshBank() {
    setPapers(undefined)
    setBankRevision(value => value + 1)
  }
  useEffect(() => {
    if (!questions) return
    const controller = new AbortController()
    getPracticeQuestions(controller.signal).then(items => {
      if (controller.signal.aborted) return
      setBank(items.map(item => ({
        id: `${item.paper_id}-${item.question.id}`, title: item.title, grade: item.grade, owner: item.owner,
        chapters: item.chapter ? [item.chapter] : [], type: item.topic, count: 1, bank: item,
      })))
      setBankFailed(false)
    }).catch(() => { if (!controller.signal.aborted) setBankFailed(true) })
    return () => controller.abort()
  }, [questions, bankRevision, live])
  const [papers, setPapers] = useState<Entry[]>()
  const [papersFailed, setPapersFailed] = useState(false)
  const [papersRevision, setPapersRevision] = useState(0)
  const [startingId, setStartingId] = useState<number | null>(null)
  const [startError, setStartError] = useState('')
  const router = useRouter()
  const [panel, setPanel] = useState<Panel>()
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

  const paperStart: PaperStart = {
    startingId,
    start(entry) {
      if (entry.owner === 'student' && entry.paperStatus !== 'in-progress') showPanel({ kind: 'duration', entry })
      else if (entry.paperId) void start(entry.paperId)
    },
    async remove(id) {
      if (!window.confirm('Xóa đề này? Câu hỏi và lịch sử tóm tắt vẫn được giữ. Lượt đang làm sẽ bị hủy.')) return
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
      .then(({ grade, papers }) => {
        if (controller.signal.aborted) return
        setPapers(grade === null ? [] : papers.map(paper => paperEntry(paper, grade)))
        setPapersFailed(false)
      })
      .catch(() => { if (!controller.signal.aborted) setPapersFailed(true) })
    return () => controller.abort()
  }, [needPapers, papersRevision, live])

  const entries = (questions ? bank : papers) ?? []
  const gradeEntries = entries.filter(entry => !filters.grade || entry.grade === filters.grade)
  const chapters = [...new Set(gradeEntries.flatMap(entry => entry.chapters))]
  const chapterEntries = gradeEntries.filter(entry => !filters.chapters.length || entry.chapters.some(chapter => filters.chapters.includes(chapter)))
  const types = [...new Set(chapterEntries.flatMap(entry => entry.type ? [entry.type] : []))]
  const query = searchText(filters.query)
  const results = chapterEntries.filter(entry =>
    (filters.source === 'all' || entry.owner === filters.source) &&
    (!filters.type || entry.type === filters.type) &&
    (questions ? matchesAttempt(entry, filters.attempt) : filters.paperStatus === 'all' || (entry.paperStatus ?? 'unattempted') === filters.paperStatus) &&
    searchText([entry.title, ...entry.chapters, entry.type].join(' ')).includes(query),
  )
  if (sort) results.sort((first, second) => {
    const order = sort.field === 'title' ? first.title.localeCompare(second.title, 'vi') : first.count - second.count
    return sort.ascending ? order : -order
  })
  const pageCount = Math.max(1, Math.ceil(results.length / pageSize))
  const currentPage = Math.min(page, pageCount)
  const offset = (currentPage - 1) * pageSize
  const visible = results.slice(offset, offset + pageSize)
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
    if (panel) dialog.current?.showModal()
  }, [panel])

  const question = panel?.kind === 'entry' ? panel.entry.bank : panel?.kind === 'practice' ? panel.entries[index]?.bank : undefined

  return (
    <div className={styles.library} data-mode={questions ? 'questions' : 'papers'} aria-label="Kho đề và câu hỏi">
      <div className={styles.libraryToolbar}>
        <div className={styles.libraryModes} role="group" aria-label="Loại nội dung">
          <button className={controls.switcherButton} aria-pressed={!questions} onClick={() => switchMode(false)}><FileText size={17} aria-hidden="true" /> Kho đề</button>
          <button className={controls.switcherButton} aria-pressed={questions} onClick={() => switchMode(true)}><Layers size={17} aria-hidden="true" /> Ngân hàng câu hỏi</button>
        </div>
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
              <button className={`${controls.switcherButton} ${styles.paperViewButton}`} aria-label="Dạng thẻ" aria-pressed={showPaperCards} onClick={() => setPaperView('cards')}><LayoutGrid size={17} aria-hidden="true" /></button>
              <button className={`${controls.switcherButton} ${styles.paperViewButton}`} aria-label="Dạng danh sách" aria-pressed={!showPaperCards} onClick={() => setPaperView('list')}><List size={18} aria-hidden="true" /></button>
            </div>
          </div>
        </div>}
        <button className={styles.libraryPrimary} disabled={uploading}
          onClick={() => questions ? showPanel({ kind: 'add' }) : onUpload()}>
          {questions ? <CirclePlus size={19} aria-hidden="true" /> : <CloudUpload size={19} aria-hidden="true" />}
          {uploading ? 'Đang tải đề…' : questions ? 'Thêm câu hỏi' : 'Tải đề lên'}
        </button>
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
          <fieldset className={styles.filterGroup}>
            <legend>Chương</legend>
            <details className={styles.chapterPicker}>
              <summary>
                <span>{filters.chapters.length ? filters.chapters.join(', ') : 'Tất cả chương'}</span>
                <ChevronDown size={15} aria-hidden="true" />
              </summary>
              <div className={styles.chapterOptions}>
                <label className={styles.chapterOption}><input type="checkbox" checked={!filters.chapters.length} onChange={() => updateFilters({ chapters: [], type: '' })} /> Tất cả chương</label>
                {chapters.map(chapter => <label className={styles.chapterOption} key={chapter}>
                  <input type="checkbox" checked={filters.chapters.includes(chapter)} onChange={event => updateFilters({
                    chapters: event.target.checked ? [...filters.chapters, chapter] : filters.chapters.filter(item => item !== chapter), type: '',
                  })} /> {chapter}
                </label>)}
              </div>
            </details>
          </fieldset>
          <fieldset className={styles.filterGroup}>
            <legend>{questions ? 'Nguồn câu hỏi' : 'Nguồn đề'}</legend>
            <div className={styles.filterOptions} data-columns="three">
              {sources.map(({ value, label }) => <button key={value} className={styles.filterChip}
                aria-pressed={filters.source === value} onClick={() => updateFilters({ source: value })}>{label}</button>)}
            </div>
          </fieldset>
          {questions && <label className={`${styles.filterGroup} grid gap-2 font-bold`}>Dạng bài
            <select aria-label="Dạng bài" className={styles.librarySelect} value={filters.type} onChange={event => updateFilters({ type: event.target.value })}>
              <option value="">Tất cả dạng</option>
              {types.map(type => <option key={type}>{type}</option>)}
            </select>
          </label>}
          <fieldset className={styles.filterGroup}>
            <legend>Trạng thái làm bài</legend>
            <div className={styles.filterOptions} data-columns="two">
              {questions
                ? attemptFilters.map(({ value, label }) => <button key={value} className={styles.filterChip}
                  aria-pressed={filters.attempt === value} onClick={() => updateFilters({ attempt: value })}>{label}</button>)
                : paperFilters.map(({ value, label }) => <button key={value} className={styles.filterChip}
                  aria-pressed={filters.paperStatus === value} onClick={() => updateFilters({ paperStatus: value })}>{label}</button>)}
            </div>
          </fieldset>
        </div>
      </aside>

      <div className={styles.libraryMain}>
        {questions && <div className={styles.librarySearchBar}>
          <LearningLibrarySearch className={styles.librarySearch} label="Tìm câu hỏi" value={filters.query} placeholder="Tìm câu hỏi…" onChange={query => updateFilters({ query })} />
          <div className={styles.librarySources} role="group" aria-label="Nguồn nội dung">
            {sources.map(({ value, label, Icon }) => <button className={controls.switcherButton} key={value} aria-pressed={filters.source === value} onClick={() => updateFilters({ source: value })}>
              <Icon size={16} aria-hidden="true" /> {label}
            </button>)}
          </div>
        </div>}

        {questions && bankFailed && <p role="alert">Chưa tải được câu hỏi. <button onClick={refreshBank}>Thử lại</button></p>}
        {questions && !bank && !bankFailed && <p role="status">Đang tải câu hỏi…</p>}
        {!questions && startError && <p className={`${styles.libraryCard} p-4 text-[#8f3722]`} role="alert">{startError}</p>}
        {!questions && (papersFailed
          ? <p className={`${styles.libraryCard} p-4 text-[#526885]`} role="alert">Không tải được danh sách đề.{' '}
            <button className="font-bold text-[#094bc7] underline" onClick={() => { setPapersFailed(false); setPapersRevision(value => value + 1) }}>Thử lại</button>
          </p>
          : !papers ? <p className={`${styles.libraryCard} p-4 text-[#526885]`} role="status">Đang tải danh sách đề…</p>
            : !papers.length && <p className={`${styles.libraryCard} p-4 text-[#526885]`}>
              Chưa có đề để luyện. Em có thể tải lên đề Word hoặc PDF.
            </p>)}

        <div className={showPaperCards ? styles.paperResults : `${styles.libraryCard} ${styles.libraryResults}`}>
          {questions && <header className={styles.librarySummary}>
            <h2 className="flex items-center gap-2" aria-live="polite">
              <Layers size={20} aria-hidden="true" /> Danh sách câu hỏi ({results.length})
            </h2>
            {(filters.type || filters.attempt === 'incorrect') && !!results.length && <button className={styles.libraryOutline} onClick={() => showPanel({ kind: 'practice', entries: results })}>
              <Play size={14} aria-hidden="true" /> {filters.type ? 'Luyện dạng này' : 'Ôn câu sai'}
            </button>}
          </header>}
          {showPaperCards ? (
            visible.length ? <PaperCards entries={visible} openEntry={entry => showPanel({ kind: 'entry', entry })} paperStart={paperStart} /> :
              !hideNoMatch && <p className={`${styles.libraryCard} p-5 text-center text-[#526885]`}>Không có đề phù hợp với bộ lọc.</p>
          ) : <table className={styles.libraryTable} aria-label={questions ? 'Danh sách câu hỏi' : 'Danh sách đề'}>
            <thead><tr>
              <th scope="col" aria-sort={sort?.field === 'title' ? (sort.ascending ? 'ascending' : 'descending') : undefined}>
                <button onClick={() => changeSort('title')}>{questions ? 'Câu hỏi' : 'Tên đề'} <ArrowDownUp size={13} aria-hidden="true" /></button>
              </th>
              <th scope="col">Nguồn</th>
              {!questions && <><th scope="col" aria-sort={sort?.field === 'count' ? (sort.ascending ? 'ascending' : 'descending') : undefined}>
                <button onClick={() => changeSort('count')}>Số câu <ArrowDownUp size={13} aria-hidden="true" /></button>
              </th><th scope="col">Trạng thái</th></>}
              <th scope="col">Thao tác</th>
            </tr></thead>
            <tbody>
              {visible.map(entry => <tr key={entry.id}>
                <td><div className={styles.libraryEntry}>
                  <span className={styles.symbol}><FileText size={19} aria-hidden="true" /></span>
                  <div className="min-w-0"><strong>{entry.title}</strong>
                    {questions && <small>{entry.chapters[0] || 'Chưa phân loại'}{entry.type && ` · ${entry.type}`} · {comparisonLabels[getAttemptStatus(entry)]}</small>}
                  </div>
                </div></td>
                <td><span className={styles.libraryBadge} data-owner={entry.owner}>
                  {entry.owner === 'teacher' ? <><BookOpen size={15} aria-hidden="true" /> Của cô</> : <><UserRound size={15} aria-hidden="true" /> Của em</>}
                </span></td>
                {!questions && <><td>{entry.count} câu{entry.durationMinutes ? ` · ${entry.durationMinutes} phút` : ''}</td><td>
                  <span className={styles.paperStatus} data-status={entry.paperStatus ?? 'unattempted'}>
                    {paperStatusLabels[entry.paperStatus ?? 'unattempted']}
                  </span>
                </td></>}
                <td>{paperAction(entry, styles.libraryOutline, paperStart) ??
                  <button className={styles.libraryOutline} onClick={() => showPanel({ kind: 'entry', entry })}>{questions ? 'Xem câu' : 'Chi tiết'}</button>}
                </td>
              </tr>)}
              {!visible.length && !hideNoMatch && <tr><td colSpan={questions ? 3 : 5} className="text-center text-[#526885]">Không có {noun} phù hợp với bộ lọc.</td></tr>}
            </tbody>
          </table>}
          <footer className={styles.libraryFooter}>
            <span>{results.length ? `Hiển thị ${offset + 1}–${offset + visible.length} trong ${results.length} ${noun}` : `0 ${noun}`}</span>
            <div className="flex flex-wrap items-center gap-2" aria-label="Phân trang">
              <select className={styles.librarySelect} aria-label="Số mục mỗi trang" value={pageSize} onChange={event => { setPageSize(Number(event.target.value)); setPage(1) }}>
                {[5, 10, 20].map(size => <option key={size} value={size}>{size} / trang</option>)}
              </select>
              <button className={styles.libraryPage} aria-label="Trang trước" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}><ChevronLeft size={17} aria-hidden="true" /></button>
              <span className={styles.libraryPage} aria-current="page" aria-label={`Trang ${currentPage}`}>{currentPage}</span>
              <button className={styles.libraryPage} aria-label="Trang sau" disabled={currentPage === pageCount} onClick={() => setPage(currentPage + 1)}><ChevronRight size={17} aria-hidden="true" /></button>
            </div>
          </footer>
        </div>

      </div>

      <dialog ref={dialog} className={styles.libraryDialog} style={question ? { width: 'min(54rem, 96vw)' } : undefined} aria-labelledby="practice-library-dialog-title" onClose={() => setPanel(undefined)}>
        <header className="mb-4 flex items-start justify-between gap-3">
          <h2 id="practice-library-dialog-title" className="text-lg font-extrabold">
            {panel?.kind === 'duration' ? 'Thời lượng luyện tập' : panel?.kind === 'add' ? 'Thêm câu hỏi' : panel?.kind === 'practice' ? `Câu ${index + 1}/${panel.entries.length}` : 'Luyện câu hỏi'}
          </h2>
          <button aria-label="Đóng" className={styles.libraryPage} onClick={() => dialog.current?.close()}><X size={17} aria-hidden="true" /></button>
        </header>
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
