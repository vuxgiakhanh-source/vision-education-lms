import { TeacherSchedulePage } from '../../../features/teacher/schedule/pages/TeacherSchedulePage'
import { teacherWeeklyPreview } from '../../../features/teacher/schedule/weekly/mock/teacherWeeklyPreview'

export default async function TeacherScheduleRoute({ searchParams }: {
    searchParams: Promise<{ live?: string | string[] }>
}) {
    const showPreview = process.env.NODE_ENV === 'development' && (await searchParams).live !== '1'

    return showPreview
        ? <TeacherSchedulePage key="preview" preview={teacherWeeklyPreview} />
        : <TeacherSchedulePage key="live" />
}
