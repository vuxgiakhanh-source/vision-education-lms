import { TeacherClassesPage } from '../../../features/teacher/classes/overview/pages/TeacherClassesPage'
import { TeacherAttendanceShortcutPage } from '../../../features/teacher/classes/attendance/pages/TeacherAttendanceShortcutPage'

export default async function TeacherClassesRoute({ searchParams }: {
    searchParams: Promise<{ attendance?: string | string[]; preview?: string | string[] }>
}) {
    const { attendance, preview } = await searchParams
    if (attendance !== undefined) {
        const id = typeof attendance === 'string' && /^\d+$/.test(attendance) ? Number(attendance) : 0
        const sessionId = Number.isSafeInteger(id) && id > 0 ? id : null
        const usePreview = process.env.NODE_ENV === 'development' && preview === '1'
        return <TeacherAttendanceShortcutPage key={`${usePreview}:${sessionId}`} sessionId={sessionId} preview={usePreview} />
    }
    return <TeacherClassesPage />
}
