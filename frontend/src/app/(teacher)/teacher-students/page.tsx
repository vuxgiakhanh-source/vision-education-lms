import { TeacherStudentsPage } from '../../../features/teacher/students/pages/TeacherStudentsPage'

export default async function StudentsPage({ searchParams }: { searchParams: Promise<{ q?: string | string[]; attention?: string | string[] }> }) {
    const { q, attention } = await searchParams
    return <TeacherStudentsPage key={attention === '1' ? 'attention' : 'all'} initialAttention={attention === '1'}
        initialQuery={typeof q === 'string' ? q : ''} />
}
