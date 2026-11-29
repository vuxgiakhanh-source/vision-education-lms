import { StudentExamRoom } from '../../../features/student/exams/room/StudentExamRoom'

export default async function StudentExamsRoute({
    searchParams,
}: {
    searchParams: Promise<{ preview?: string | string[] }>
}) {
    if (process.env.NODE_ENV === 'development' && (await searchParams).preview === '1') {
        const { StudentExamPreview } = await import('../../../features/student/exams/overview/mock/StudentExamPreview')
        return <StudentExamPreview />
    }

    return <StudentExamRoom />
}
