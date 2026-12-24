import type { BankQuestion, SavedCollection, StudentPracticePaper } from './types/studentPracticeTypes'

// Dữ liệu và bộ lọc của Kho đề, Ngân hàng câu hỏi trong Tự luyện.
export const sources = [
  { value: 'all', label: 'Tất cả' },
  { value: 'teacher', label: 'Của cô' },
  { value: 'student', label: 'Của em' },
] as const

export type PracticeSource = (typeof sources)[number]['value']
export type PracticeQuestionFilter = { grade?: number; lesson?: string; chapter?: string; type?: string; reviewWrong?: boolean }
export type Owner = Exclude<PracticeSource, 'all'>
export type PaperStatus = 'unattempted' | 'in-progress' | 'attempted'
export type Entry = {
  id: string; title: string; owner: Owner; grade?: number; chapters: string[]; count: number;
  category?: string; type?: string; lesson?: string; bank?: BankQuestion; paperStatus?: PaperStatus
  durationMinutes?: number | null; paperId?: number; collection?: SavedCollection
}

export const attemptFilters = [
  [{ value: 'all', label: 'Tất cả' }],
  [{ value: 'unattempted', label: 'Chưa làm' }, { value: 'attempted', label: 'Đã làm' }],
  [{ value: 'correct', label: 'Làm đúng' }, { value: 'incorrect', label: 'Làm sai' }],
] as const
export type AttemptFilter = (typeof attemptFilters)[number][number]['value']
export const formats = { multiple_choice: 'Trắc nghiệm', true_false: 'Đúng/Sai', short_answer: 'Trả lời ngắn' } as const

export function questionBranch(entry: Entry) {
  return [entry.lesson, entry.type].filter(Boolean).join(' / ')
}

export const comparisonLabels = { correct: 'Làm đúng', incorrect: 'Làm sai', pending: 'Chưa đối chiếu', unattempted: 'Chưa làm' }
export const paperStatusLabels: Record<PaperStatus, string> = {
  unattempted: 'Chưa làm', 'in-progress': 'Đang làm', attempted: 'Đã làm',
}
export const paperFilters = [{ value: 'all', label: 'Tất cả' }, ...Object.entries(paperStatusLabels).map(
  ([value, label]) => ({ value: value as PaperStatus, label }),
)] as const

export const unclassified = 'Chưa phân loại'
export function paperEntry(paper: StudentPracticePaper): Entry {
  return {
    id: `paper-${paper.id}`, title: paper.title, owner: paper.owner ?? 'teacher', grade: paper.grade, chapters: paper.chapters ?? [], count: paper.question_count,
    category: paper.category ?? unclassified, durationMinutes: paper.duration_minutes, paperId: paper.id, paperStatus: paper.status,
  }
}

export function getAttemptStatus(entry: Entry) {
  return entry.bank?.status ?? 'unattempted'
}

export function matchesAttempt(entry: Entry, filter: AttemptFilter) {
  if (filter === 'all') return true
  const status = getAttemptStatus(entry)
  return filter === 'attempted' ? status !== 'unattempted' : status === filter
}

export type Filters = { query: string; source: PracticeSource; grade: number; chapters: string[]; categories: string[]; type: string; formats: string[]; difficulties: string[]; attempt: AttemptFilter; paperStatus: PaperStatus | 'all' }
export const emptyFilters: Filters = { query: '', source: 'all', grade: 0, chapters: [], categories: [], type: '', formats: [], difficulties: [], attempt: 'all', paperStatus: 'all' }
export type Sort = { field: 'title' | 'count'; ascending: boolean }
