import { TeacherExamOverview } from '../../../features/teacher/exams/overview/pages/TeacherExamOverview'
import '../../../features/teacher/exams/overview/pages/TeacherExamOverview.css'

export default async function TeacherExamsPage({
    searchParams,
}: {
    searchParams: Promise<{ preview?: string; q?: string; created?: string }>
}) {
    const { preview, q, created } = await searchParams
    const createdId = Number(created)
    return <TeacherExamOverview
        preview={process.env.NODE_ENV === 'development' && preview === '1'}
        query={typeof q === 'string' ? q : ''}
        createdId={Number.isSafeInteger(createdId) && createdId > 0 ? createdId : null}
    />
}
