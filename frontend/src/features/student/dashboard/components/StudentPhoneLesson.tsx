import Link from 'next/link'
import { ArrowLeftRight, Clock } from 'lucide-react'
import { RetryButton } from '../../../../components/RetryButton'
import { StudentPhoneMessage } from '../../../../components/layout/student/StudentPhoneParts'
import { formatLocalTimeRange, formatWeekdayDate } from '../../../../lib/date'
import type { StudentAttendanceResponse } from '../services/studentAttendanceService'
import { attendanceNotes } from './StudentSelfAttendance'

export type StudentPhoneLessonProps = {
  current: StudentAttendanceResponse | null
  ongoing: boolean
  loadFailed: boolean
  message: string
  saving: boolean
  refreshing: boolean
  onCheckIn: () => void
  onRefresh: () => void
}

const heroButton = 'flex min-h-12 w-full items-center justify-center gap-2 rounded-[14px] px-4 text-[15px] font-[650] disabled:opacity-70 '
const heroSolid = heroButton + 'bg-white text-[#174f93] active:bg-[#e3eefc]'
const heroSoft = heroButton + 'bg-[#ffffff26] text-white active:bg-[#ffffff40]'

/** Thẻ xanh của buổi đang học hoặc sắp tới, kèm nút điểm danh. */
export function StudentPhoneLesson({ current, ongoing, loadFailed, message, saving, refreshing, onCheckIn, onRefresh }: StudentPhoneLessonProps) {
  const lesson = current?.lesson
  if (!lesson) return <StudentPhoneMessage>
    {message && <p role="alert" className="mb-2 font-semibold text-[#a3263f]">{message}</p>}
    {loadFailed ? <>Không tải được buổi học. <RetryButton onClick={onRefresh} /></> : current ? 'Chưa có buổi học sắp tới.' : 'Đang tải buổi học…'}
  </StudentPhoneMessage>
  const { state } = lesson
  const date = lesson.starts_at.slice(0, 10)
  const day = ongoing ? 'Đang học' : date === current.server_now.slice(0, 10) ? 'Hôm nay' : formatWeekdayDate(date)
  return (
    <article className="rounded-[22px] bg-[linear-gradient(120deg,#1b4f94,#2573d3)] p-[18px] text-white [&_:focus-visible]:outline-white!" aria-label={ongoing ? 'Buổi đang học' : 'Buổi học sắp tới'}>
      <p className="flex items-center gap-1.5 text-[13.5px] font-semibold text-[#dbe9fc]"><Clock size={15} aria-hidden="true" />{day}, {formatLocalTimeRange(lesson.starts_at, lesson.ends_at)}</p>
      <h2 className="mt-2 text-[22px] leading-[1.3] font-[750] tracking-[-.03em] wrap-anywhere">{lesson.topic}</h2>
      <p className="mt-0.5 mb-4 text-[14px] text-[#dbe9fc]">{[lesson.teaching_week && `Buổi ${lesson.teaching_week}`, lesson.class_name].filter(Boolean).join(' · ')}</p>
      {message && <p role="alert" className="mb-3 text-[14px] font-semibold">{message}</p>}
      {state === 'open' ? <button type="button" className={heroSolid} disabled={saving} onClick={onCheckIn}>{saving ? 'Đang điểm danh…' : 'Điểm danh'}</button>
        : state === 'upcoming' ? <Link className={heroSoft} href="/student-schedule"><ArrowLeftRight size={18} aria-hidden="true" />Đổi lịch</Link>
        : state === 'present' || state === 'closed' ? <p role="status" className={heroSoft + ' active:bg-[#ffffff26]'}>{state === 'present' ? 'Đã điểm danh' : 'Đã chốt điểm danh'}</p>
        : <>
          <p role="status" className="text-[14px] leading-[1.45]">{attendanceNotes[state]}</p>
          {state === 'absent' && <button type="button" className={heroSoft + ' mt-3'} disabled={refreshing} onClick={onRefresh}>{refreshing ? 'Đang cập nhật…' : 'Cập nhật điểm danh'}</button>}
        </>}
    </article>
  )
}
