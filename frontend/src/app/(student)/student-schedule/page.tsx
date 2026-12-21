import { StudentSchedulePage } from '../../../features/student/schedule/pages/StudentSchedulePage'

export default async function ScheduleRoute({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
    const { date } = await searchParams
    const parsed = typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(date) : undefined
    const day = parsed && Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date ? date : undefined
    return <StudentSchedulePage key={day ?? 'today'} initialDate={day} />
}
