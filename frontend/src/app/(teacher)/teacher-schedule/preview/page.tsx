import { notFound } from 'next/navigation'
import { TeacherSchedulePage } from '../../../../features/teacher/schedule/pages/TeacherSchedulePage'
import { teacherWeeklyPreview } from '../../../../features/teacher/schedule/weekly/mock/teacherWeeklyPreview'

export default function TeacherSchedulePreviewRoute() {
    if (process.env.NODE_ENV !== 'development') notFound()
    return <TeacherSchedulePage preview={teacherWeeklyPreview} />
}
