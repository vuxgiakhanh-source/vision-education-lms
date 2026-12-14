import { TeacherStudentsPage } from '../../../features/teacher/students/pages/TeacherStudentsPage'

export default async function StudentsPage({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
    const { q } = await searchParams
    return <TeacherStudentsPage initialQuery={typeof q === 'string' ? q : ''} />
}
