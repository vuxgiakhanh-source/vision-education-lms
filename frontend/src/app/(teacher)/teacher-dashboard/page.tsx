import { TeacherDashboardPage } from '../../../features/teacher/dashboard/pages/TeacherDashboardPage'

export default async function TeacherDashboardRoute({ searchParams }: {
    searchParams: Promise<{ live?: string | string[] }>
}) {
    const preview = process.env.NODE_ENV === 'development' && (await searchParams).live !== '1'
    return <TeacherDashboardPage key={String(preview)} preview={preview} />
}
