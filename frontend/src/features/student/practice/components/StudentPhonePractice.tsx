import dynamic from 'next/dynamic'
import { scoreTone } from '../../../../lib/score'
import { useRouter } from 'next/navigation'
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { FileText, History, PencilLine, Upload } from 'lucide-react'
import { StudentPhoneBadge, StudentPhoneMessage, StudentPhoneRow, StudentPhoneSection, phoneCard, phoneScreen, phoneSoft } from '../../../../components/layout/student/StudentPhoneParts'
import { formatCenterDate, formatDayMonth } from '../../../../lib/date'
import { useLiveRevision } from '../../../../lib/useLiveRevision'
import type { PracticeQuestionFilter, PracticeSource } from '../practiceEntries'
import type { practiceBreakdown } from '../practiceStatistics'
import { getStudentPracticePapers, startStudentPractice } from '../services/studentPracticeService'
import type { PracticeHistoryItem, StudentPracticePapers } from '../types/studentPracticeTypes'
import { StudentPracticePrompt } from './StudentPracticePrompt'

const StudentRandomReview = dynamic(() => import('./StudentRandomReview'))

const tile = 'flex min-h-[116px] flex-col justify-between gap-3.5 rounded-[20px] p-[17px] text-left text-[16px] leading-[1.3] font-bold disabled:opacity-60 '
/** Màu theo mức làm đúng, để hai chương cùng phần trăm không khác màu. */
const barColor = (percent: number) => percent < 50 ? 'bg-[#e0563f]' : percent < 80 ? 'bg-[#e79a25]' : 'bg-[#2573d3]'

function StudentUnfinishedPapers({ onOpenLibrary }: { onOpenLibrary: (source: PracticeSource) => void }) {
  const [library, setLibrary] = useState<StudentPracticePapers>()
  const [opening, setOpening] = useState<number>()
  const [failed, setFailed] = useState(false)
  const live = useLiveRevision(true, 'practice', 'exams', 'personal', 'class_catalog')
  const router = useRouter()

  useEffect(() => {
    const controller = new AbortController()
    // Tải lỗi thì giữ danh sách đang có; Kho đề vẫn mở được bài làm dở.
    getStudentPracticePapers(controller.signal).then(data => { if (!controller.signal.aborted) setLibrary(data) }, () => {})
    return () => controller.abort()
  }, [live])

  async function resume(paperId: number) {
    setOpening(paperId)
    setFailed(false)
    try {
      const attempt = await startStudentPractice(paperId)
      router.push(`/student-practice/attempts/${attempt.attempt_id}`)
    } catch {
      setOpening(undefined)
      setFailed(true)
    }
  }

  const papers = library?.papers.filter(paper => paper.status === 'in-progress') ?? []
  const collections = library?.collections?.filter(item => item.status === 'in-progress') ?? []
  if (!papers.length && !collections.length) return null
  return (
    <StudentPhoneSection title="Đang làm dở">
      {failed && <p role="alert" className="mx-1 mb-2 text-[13.5px] text-[#a3263f]">Chưa mở được bài. Kiểm tra mạng rồi thử lại.</p>}
      <ul className={phoneCard}>
        {papers.map(paper => <StudentPhoneRow key={paper.id} icon={PencilLine} tone="blue" title={paper.title} disabled={opening !== undefined}
          note={[`${paper.question_count} câu`, paper.duration_minutes && `${paper.duration_minutes} phút`].filter(Boolean).join(' · ')}
          onClick={() => void resume(paper.id)} end={<StudentPhoneBadge tone="blue">{opening === paper.id ? 'Đang mở…' : 'Làm tiếp'}</StudentPhoneBadge>} />)}
        {collections.map(item => <StudentPhoneRow key={item.id} icon={PencilLine} tone="blue" title={item.title} note={`${item.questions.length} câu · Đề em tự ghép`}
          onClick={() => onOpenLibrary('student')} end={<StudentPhoneBadge tone="blue">Mở kho đề</StudentPhoneBadge>} />)}
      </ul>
    </StudentPhoneSection>
  )
}

function dayLabel({ days_ago: daysAgo, submitted_at: submittedAt }: PracticeHistoryItem) {
  return daysAgo === 0 ? 'Hôm nay' : daysAgo === 1 ? 'Hôm qua' : formatDayMonth(formatCenterDate(new Date(submittedAt)))
}

export function StudentPhonePractice({ chapters, history, feedback, uploading, onUpload, onOpenLibrary, onStatistics }: {
  chapters: ReturnType<typeof practiceBreakdown>['chapters']
  history: PracticeHistoryItem[]
  /** Dòng đang tải hoặc báo lỗi, thay cho lịch sử. */
  feedback: ReactNode
  uploading: boolean
  onUpload: () => void
  onOpenLibrary: (source: PracticeSource, questions?: PracticeQuestionFilter) => void
  onStatistics: () => void
}) {
  const [review, setReview] = useState<PracticeHistoryItem>()
  const router = useRouter()
  return (
    <div className={phoneScreen}>
      <div className="grid grid-cols-2 gap-[11px]">
        <button type="button" className={tile + 'bg-[#e3eefc] text-[#185aa9]'} onClick={() => onOpenLibrary('teacher')}>
          <FileText size={24} strokeWidth={1.9} aria-hidden="true" /><span>Làm đề<br />của cô</span></button>
        <button type="button" className={tile + 'bg-[#dcf5e9] text-[#0c6b4b]'} disabled={uploading} onClick={onUpload}>
          <Upload size={24} strokeWidth={1.9} aria-hidden="true" /><span>{uploading ? 'Đang tải đề…' : <>Tải đề lên<br />của em</>}</span></button>
      </div>

      <StudentUnfinishedPapers onOpenLibrary={onOpenLibrary} />

      <StudentPhoneSection title="Chương cần cải thiện" action={{ label: 'Xem chi tiết', onClick: onStatistics }}>
        <div className={phoneCard + ' p-4'}>
          {!chapters.length && <p className="mb-4 text-center text-[14px] text-[#566d89]">Chưa có kết quả theo chương trong 30 ngày qua.</p>}
          {chapters.slice(0, 3).map(({ chapter, correct, checked }) => {
            const percent = Math.round(100 * correct / checked)
            return <div key={chapter} className="mb-[15px]">
              <p className="mb-[7px] flex items-baseline justify-between gap-3 text-[14px] leading-[1.35]"><b className="min-w-0 wrap-anywhere">{chapter}</b><span className="flex-none text-[13px] text-[#566d89]">{percent}% đúng</span></p>
              <div className="h-2 overflow-hidden rounded-full bg-[#e8eef6]" aria-hidden="true">
                <div className={'h-full w-(--accuracy) rounded-full ' + barColor(percent)} style={{ '--accuracy': percent + '%' } as CSSProperties} />
              </div>
            </div>
          })}
          <button type="button" className={phoneSoft} onClick={() => onOpenLibrary('all', { reviewWrong: true })}>Ôn câu sai</button>
        </div>
      </StudentPhoneSection>

      <StudentPhoneSection title="Lịch sử luyện tập" action={{ label: 'Xem 30 ngày', onClick: onStatistics }}>
        {feedback ? <StudentPhoneMessage>{feedback}</StudentPhoneMessage> : !history.length ? <StudentPhoneMessage>Chưa có bài luyện nào đã nộp trong 30 ngày qua.</StudentPhoneMessage>
          : <ul className={phoneCard}>
            {history.slice(0, 3).map(item => <StudentPhoneRow key={item.random_id ? 'random-' + item.random_id : item.attempt_id} icon={History} tone="blue"
              title={item.paper_title + (item.available ? '' : ' (đề đã xóa)')}
              note={`${dayLabel(item)} · ${item.gradable ? `${item.correct}/${item.gradable} câu đúng` : 'Chưa có đáp án'}`}
              onClick={item.random_id ? () => setReview(item) : item.available ? () => router.push(`/student-practice/attempts/${item.attempt_id}`) : undefined}
              end={item.gradable > 0 && <b className={'text-[18px] tabular-nums ' + scoreTone(10 * item.correct / item.gradable)}>{Math.round(100 * item.correct / item.gradable)}%</b>} />)}
          </ul>}
      </StudentPhoneSection>

      <StudentPhoneSection title="Soạn đề Word để tải lên">
        <div className={phoneCard + ' flex overflow-visible! items-center justify-between gap-3 p-4 [&_[role=status]]:top-auto! [&_[role=status]]:bottom-full! [&_[role=status]]:mb-2'}>
          <p className="min-w-0 text-[13px] leading-[1.45] text-[#566d89]">Chép lệnh, dán vào AI để chuyển đề sang Word đúng mẫu.</p>
          <StudentPracticePrompt />
        </div>
      </StudentPhoneSection>
      {review?.random_id && <StudentRandomReview id={review.random_id} title={review.paper_title} close={() => setReview(undefined)} />}
    </div>
  )
}
