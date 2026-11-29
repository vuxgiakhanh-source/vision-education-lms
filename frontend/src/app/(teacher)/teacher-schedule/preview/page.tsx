import { TeacherSchedulePage } from '../../../../features/teacher/schedule/pages/TeacherSchedulePage'
import { teacherWeeklyPreview } from '../../../../features/teacher/schedule/weekly/mock/teacherWeeklyPreview'

export default function TeacherSchedulePreviewRoute() {
    return <TeacherSchedulePage preview={teacherWeeklyPreview} />
}
