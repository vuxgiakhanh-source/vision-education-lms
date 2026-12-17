import { TeacherSchedulePage } from '../../../features/teacher/schedule/pages/TeacherSchedulePage'
import { teacherWeeklyPreview } from '../../../features/teacher/schedule/weekly/mock/teacherWeeklyPreview'

export default async function TeacherScheduleRoute({ searchParams }: {
    searchParams: Promise<{ preview?: string | string[]; session?: string; date?: string }>
}) {
    const { preview, session, date } = await searchParams
    const showPreview = process.env.NODE_ENV === 'development' && preview === '1'
    const id = Number(session)
    const sessionId = typeof session === 'string' && /^\d+$/.test(session) && Number.isSafeInteger(id) && id > 0 ? id : undefined
    const parsedDate = typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T00:00:00Z`) : undefined
    const initialDate = parsedDate && Number.isFinite(parsedDate.getTime()) && parsedDate.toISOString().slice(0, 10) === date ? date : undefined

    return <TeacherSchedulePage
        key={`${showPreview ? 'preview' : 'live'}:${sessionId ?? ''}:${initialDate ?? ''}`}
        preview={showPreview ? teacherWeeklyPreview : undefined}
        initialDate={initialDate}
        initialSessionId={sessionId}
    />
}
