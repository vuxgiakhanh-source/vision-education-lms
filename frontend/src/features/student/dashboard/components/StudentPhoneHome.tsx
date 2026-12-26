import { ClipboardList, PencilLine } from 'lucide-react'
import { StudentPhoneBadge, StudentPhoneMessage, StudentPhoneRow, StudentPhoneSection, phoneCard, phoneScreen } from '../../../../components/layout/student/StudentPhoneParts'
import { examAction, examBadge, examDay, examDeadline, isHomework, pendingExams } from '../../exams/overview/components/studentPhoneExamText'
import type { StudentAttendanceTotals } from '../services/studentAttendanceService'
import { StudentAttendanceChart } from './StudentAttendanceChart'
import { StudentPhoneFiles } from './StudentPhoneFiles'
import { StudentPhoneLesson, type StudentPhoneLessonProps } from './StudentPhoneLesson'
import { useStudentResources } from './useStudentResources'

type Props = StudentPhoneLessonProps & {
  attendance: StudentAttendanceTotals | 'failed' | undefined
  onDocumentDetails: (detail: { title: string; copy: string }) => void
}

export function StudentPhoneHome({ attendance, onDocumentDetails, ...lessonProps }: Props) {
  const { files: library, grade, exams } = useStudentResources('assigned')
  // Kho gửi tài liệu cả ba khối, Trang chủ chỉ báo tài liệu mới của khối em.
  const files = Array.isArray(library) ? library.filter(file => file.grade === grade) : library
  const pending = Array.isArray(exams) ? pendingExams(exams) : []

  return (
    <div className={phoneScreen} data-live>
      <StudentPhoneLesson {...lessonProps} />

      <StudentPhoneSection title="Cần làm" action={pending.length > 4 ? { label: 'Xem tất cả', href: '/student-exams' } : undefined}>
        {pending.length ? <ul className={phoneCard}>
          {pending.slice(0, 4).map(exam => {
            const homework = isHomework(exam)
            const waiting = exam.state === 'upcoming' || exam.state === 'lobby'
            const due = examDeadline(exam)
            const note = waiting ? `Mở lúc ${exam.opens_at.slice(11, 16)} ${examDay(exam.opens_at).toLowerCase()}${homework ? '' : ` · ${exam.duration_minutes} phút`}`
              : `Hạn ${due.slice(11, 16)} ${examDay(due).toLowerCase()}`
            return <StudentPhoneRow key={exam.exam_id} icon={homework ? PencilLine : ClipboardList} tone={homework ? 'pink' : 'amber'} title={exam.title} note={note}
              href={`/student-exams#exam-${exam.exam_id}`}
              end={waiting ? <StudentPhoneBadge tone="amber">{examBadge(exam.state).label}</StudentPhoneBadge> : <StudentPhoneBadge tone="blue">{examAction(exam)}</StudentPhoneBadge>} />
          })}
        </ul> : <StudentPhoneMessage>{!exams ? 'Đang tải…' : exams === 'failed' ? 'Chưa tải được bài được giao.' : 'Em đã làm hết bài được giao.'}</StudentPhoneMessage>}
      </StudentPhoneSection>

      <StudentPhoneSection title="Tài liệu mới" action={{ label: 'Xem tất cả', href: '/student-materials' }}>
        {Array.isArray(files) && files.length ? <ul className={phoneCard}>
          <StudentPhoneFiles files={files.slice(0, 3)} showLesson onDocumentDetails={onDocumentDetails} />
        </ul> : <StudentPhoneMessage>{!files ? 'Đang tải tài liệu…' : files === 'failed' ? 'Chưa tải được tài liệu.' : 'Chưa có tài liệu.'}</StudentPhoneMessage>}
      </StudentPhoneSection>

      <StudentPhoneSection title="Chuyên cần">
        {attendance && attendance !== 'failed' && attendance.present + attendance.absent > 0 ? <div className={phoneCard + ' p-4'}><StudentAttendanceChart totals={attendance} /></div>
          : <StudentPhoneMessage>{!attendance ? 'Đang tải chuyên cần…' : attendance === 'failed' ? 'Không tải được chuyên cần.' : 'Chưa có kết quả điểm danh.'}</StudentPhoneMessage>}
      </StudentPhoneSection>
    </div>
  )
}
