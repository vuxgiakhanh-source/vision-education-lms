import { TeacherClassesPage } from '../../../features/teacher/classes/overview/pages/TeacherClassesPage'
import { TeacherAttendanceShortcutPage } from '../../../features/teacher/classes/attendance/pages/TeacherAttendanceShortcutPage'

export default async function TeacherClassesRoute({ searchParams }: {
    searchParams: Promise<{ attendance?: string | string[] }>
}) {
    const { attendance } = await searchParams
    if (attendance !== undefined) {
        const id = typeof attendance === 'string' && /^\d+$/.test(attendance) ? Number(attendance) : 0
        const sessionId = Number.isSafeInteger(id) && id > 0 ? id : null
        return <TeacherAttendanceShortcutPage key={sessionId} sessionId={sessionId} />
    }
    return <TeacherClassesPage />
}
