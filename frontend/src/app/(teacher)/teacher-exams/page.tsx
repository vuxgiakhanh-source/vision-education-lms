import { TeacherExamOverview } from '../../../features/teacher/exams/overview/pages/TeacherExamOverview'

export default async function TeacherExamsPage({
    searchParams,
}: {
    searchParams: Promise<{ q?: string; created?: string }>
}) {
    const { q, created } = await searchParams
    const createdId = Number(created)
    return <TeacherExamOverview
        query={typeof q === 'string' ? q : ''}
        createdId={Number.isSafeInteger(createdId) && createdId > 0 ? createdId : null}
    />
}
