import { TeacherDashboardPage } from '../../../features/teacher/dashboard/pages/TeacherDashboardPage'

export default async function TeacherDashboardRoute({ searchParams }: {
    searchParams: Promise<{ preview?: string | string[] }>
}) {
    const params = await searchParams
    const preview = process.env.NODE_ENV === 'development' && params.preview === '1'
    return <TeacherDashboardPage key={String(preview)} preview={preview} />
}
