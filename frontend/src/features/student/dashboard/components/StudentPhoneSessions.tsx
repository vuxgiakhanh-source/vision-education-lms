import Link from 'next/link'
import { useState, type ReactNode } from 'react'
import { ArrowLeftRight, ChevronDown, PencilLine } from 'lucide-react'
import { RetryButton } from '../../../../components/RetryButton'
import { StudentPhoneBadge, StudentPhoneMessage, StudentPhoneRow, StudentPhoneSection, phoneCard, phoneScreen, phoneSoft } from '../../../../components/layout/student/StudentPhoneParts'
import { formatDayMonth, formatLocalTimeRange, weekdayIndex } from '../../../../lib/date'
import { examAction, examDay, examDeadline, pendingExams } from '../../exams/overview/components/studentPhoneExamText'
import type { StudentExam } from '../../exams/room/types/studentExamRoomTypes'
import type { StudentMaterial } from '../../materials/services/studentMaterialService'
import { WEEK_DAYS } from '../../schedule/weekly/components/StudentWeeklyGrid'
import type { StudentAttendanceLesson, StudentAttendanceResponse } from '../services/studentAttendanceService'
import { homeworkLabels } from './StudentDashboardResources'
import { StudentPhoneFiles } from './StudentPhoneFiles'
import type { StudentPhoneLessonProps } from './StudentPhoneLesson'
import { StudentScoreForms } from './StudentScoreForms'
import { attendanceNotes } from './StudentSelfAttendance'
import { sessionResources, useStudentClassSessions, type ClassSession } from './useStudentClassSessions'

type DocumentDetails = (detail: { title: string; copy: string }) => void

function StudentHomeworkRow({ exam }: { exam: StudentExam }) {
  const due = examDeadline(exam)
  const [pending] = pendingExams([exam])
  const action = pending && examAction(pending)
  const status = exam.homework_status ?? 'pending'
  return <StudentPhoneRow icon={PencilLine} tone="pink" title={exam.title} note={`Hạn ${due.slice(11, 16)} ${examDay(due).toLowerCase()}`} href={`/student-exams#exam-${exam.exam_id}`}
    end={action ? <StudentPhoneBadge tone="blue">{action}</StudentPhoneBadge>
      : <StudentPhoneBadge tone={status === 'submitted' ? 'green' : status === 'overdue' ? 'red' : 'gray'}>{homeworkLabels[status]}</StudentPhoneBadge>} />
}

function StudentSessionResources({ materials, assigned, onDocumentDetails, onRetry }: {
  materials: StudentMaterial[] | 'failed' | undefined
  assigned: StudentExam[] | 'failed' | undefined
  onDocumentDetails: DocumentDetails
  onRetry: () => void
}) {
  const note = 'px-4 py-3.5 text-[13.5px] text-[#566d89] not-first:border-t not-first:border-[#e9eff7]'
  const empty = Array.isArray(materials) && Array.isArray(assigned) && !materials.length && !assigned.length
  return (
    <ul>
      {Array.isArray(assigned) ? assigned.map(exam => <StudentHomeworkRow key={exam.exam_id} exam={exam} />)
        : <li className={note}>{assigned ? 'Chưa tải được bài tập.' : 'Đang tải bài tập…'}</li>}
      {Array.isArray(materials) ? <StudentPhoneFiles files={materials} onDocumentDetails={onDocumentDetails} />
        : <li className={note}>{materials ? <>Chưa tải được tài liệu. <RetryButton onClick={onRetry} /></> : 'Đang tải tài liệu…'}</li>}
      {empty && <li className={note}>Buổi này chưa có tài liệu hay bài tập.</li>}
    </ul>
  )
}

/** Một buổi học: ô ngày, tên buổi, số bài tập và tài liệu. Bấm để mở danh sách bên dưới. Buổi hiện tại tô xanh và mở sẵn. */
function StudentSessionCard({ session, current = false, children, materials, assigned, ...rest }: {
  session: ClassSession
  current?: boolean
  /** Phần điểm danh của buổi hiện tại. */
  children?: ReactNode
} & Parameters<typeof StudentSessionResources>[0]) {
  const [open, setOpen] = useState(current)
  const date = session.starts_at.slice(0, 10)
  const counts = [
    Array.isArray(assigned) && assigned.length > 0 && { tone: 'pink' as const, text: `${assigned.length} bài tập` },
    Array.isArray(materials) && materials.length > 0 && { tone: 'blue' as const, text: `${materials.length} tài liệu` },
  ].filter(item => item !== false)
  return (
    <article data-current={current || undefined} className={phoneCard + ' group/card data-current:border-[#1b4f94] data-current:shadow-[0_10px_24px_#1b4f9433]'}>
      <div className="group-data-current/card:bg-[linear-gradient(120deg,#1b4f94,#2573d3)] group-data-current/card:text-white group-data-current/card:[&_:focus-visible]:outline-white!">
        <button type="button" className="group flex w-full items-center gap-3 p-3 pr-3.5 text-left -outline-offset-4! active:bg-[#2573d314]" aria-expanded={open} onClick={() => setOpen(value => !value)}>
          <span className="grid w-[54px] flex-none self-start overflow-hidden rounded-[14px] bg-[#e3eefc] text-center text-[#174f93] tabular-nums group-data-current/card:bg-white">
            <span className="bg-[#1b4f94] py-[3px] text-[11.5px] leading-[1.35] font-bold text-white group-data-current/card:bg-[#ffd166] group-data-current/card:text-[#4a3200]">{WEEK_DAYS[weekdayIndex(date)]}</span>
            <b className="py-[7px] text-[15.5px] leading-[1.3]">{formatDayMonth(date)}</b>
          </span>
          <span className="min-w-0 flex-1">
            <strong className="block text-[16px] leading-[1.35] font-bold wrap-anywhere group-data-current/card:text-[18px]">{session.topic.trim() || 'Buổi học'}</strong>
            <span className="mt-0.5 block text-[13px] leading-[1.4] text-[#48617f] group-data-current/card:text-[#dbe9fc]">
              {[session.teaching_week !== null && `Buổi ${session.teaching_week}`, formatLocalTimeRange(session.starts_at, session.ends_at)].filter(Boolean).join(' · ')}</span>
            {counts.length > 0 && <span className="mt-2 flex flex-wrap gap-1.5">{counts.map(({ tone, text }) => <StudentPhoneBadge key={text} tone={tone}>{text}</StudentPhoneBadge>)}</span>}
          </span>
          <ChevronDown size={20} className="flex-none text-[#1a5fb4] transition-transform group-aria-expanded:rotate-180 group-data-current/card:text-white motion-reduce:transition-none" aria-hidden="true" />
        </button>
        {children}
      </div>
      {open && <div className="border-t border-[#e0e8f3]"><StudentSessionResources materials={materials} assigned={assigned} {...rest} /></div>}
    </article>
  )
}

// Nút trên nền xanh của buổi hiện tại.
const lessonButton = phoneSoft + ' bg-white! active:bg-[#e3eefc]!'

type CheckInProps = Pick<StudentPhoneLessonProps, 'message' | 'saving' | 'refreshing' | 'onCheckIn' | 'onRefresh'>

function StudentCheckInArea({ state, message, saving, refreshing, onCheckIn, onRefresh }: CheckInProps & { state: StudentAttendanceLesson['state'] }) {
  const note = state === 'absent' || state === 'teacher_controlled' ? attendanceNotes[state] : ''
  if (!message && (state === 'present' || state === 'closed')) return null
  return (
    <div className="grid gap-2.5 px-3 pb-3 text-[14px] leading-[1.45]">
      {message && <p role="alert" className="font-semibold">{message}</p>}
      {note && <p role="status" className="text-[#dbe9fc]">{note}</p>}
      {state === 'open' && <button type="button" className={lessonButton} disabled={saving} onClick={onCheckIn}>{saving ? 'Đang điểm danh…' : 'Điểm danh'}</button>}
      {state === 'upcoming' && <Link href="/student-schedule" className={lessonButton}><ArrowLeftRight size={18} aria-hidden="true" />Đổi lịch</Link>}
      {state === 'absent' && <button type="button" className={lessonButton} disabled={refreshing} onClick={onRefresh}>{refreshing ? 'Đang cập nhật…' : 'Cập nhật điểm danh'}</button>}
    </div>
  )
}

/** Tab Buổi học trên điện thoại: buổi hiện tại mở sẵn tài liệu và bài tập, các buổi trước bấm vào mới mở. */
export function StudentPhoneSessions({ current, ongoing, onDocumentDetails, ...checkIn }: CheckInProps & {
  ongoing: boolean
  current: StudentAttendanceResponse
  onDocumentDetails: DocumentDetails
}) {
  const { past, library, homework, loading, failed, reload, showEarlier, retryMaterials } = useStudentClassSessions(current, 4)
  const { lesson } = current
  const resources = (session: ClassSession) => ({ ...sessionResources(session, library, homework), onDocumentDetails, onRetry: retryMaterials })

  return (
    <div className={phoneScreen}>
      <StudentPhoneSection title={ongoing ? 'Buổi đang học' : 'Buổi sắp tới'}
        note={lesson?.state === 'present' ? 'Đã điểm danh' : lesson?.state === 'closed' ? 'Đã chốt điểm danh' : undefined}>
        {lesson ? <StudentSessionCard key={lesson.id} session={lesson} current {...resources(lesson)}>
          <StudentCheckInArea state={lesson.state} {...checkIn} />
        </StudentSessionCard> : <StudentPhoneMessage>Chưa có buổi học sắp tới.</StudentPhoneMessage>}
      </StudentPhoneSection>

      <StudentScoreForms visible />

      <StudentPhoneSection title="Các buổi trước" action={{ label: 'Xem lịch lớp', href: '/student-schedule' }}>
        {past.length > 0 && <ul className="mb-[9px] grid gap-[9px]">{past.map(session => <li key={session.id}><StudentSessionCard session={session} {...resources(session)} /></li>)}</ul>}
        {failed ? <StudentPhoneMessage alert>Không tải được các buổi trước. <RetryButton onClick={reload} /></StudentPhoneMessage> : <>
          {!past.length && !loading && <div className="mb-[9px]"><StudentPhoneMessage>Chưa có buổi nào trong khoảng thời gian này.</StudentPhoneMessage></div>}
          <button type="button" className={phoneSoft} disabled={loading} onClick={showEarlier}>{loading ? 'Đang tải…' : 'Xem các buổi cũ hơn'}</button>
        </>}
      </StudentPhoneSection>
    </div>
  )
}
