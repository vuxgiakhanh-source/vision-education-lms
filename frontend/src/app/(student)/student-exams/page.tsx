import { StudentExamRoomPage } from '../../../features/student/exams/room/pages/StudentExamRoomPage'

export default async function StudentExamsRoute({
    searchParams,
}: {
    searchParams: Promise<{ preview?: string | string[] }>
}) {
    if (process.env.NODE_ENV === 'development') {
        if ((await searchParams).preview === '1') {
            const { StudentExamPreview } = await import('../../../features/student/exams/overview/mock/StudentExamPreview')
            return <StudentExamPreview />
        }
        const { getStudentExamHomeworkMock } = await import('../../../features/student/exams/overview/mock/studentExamHomeworkMock')
        return <StudentExamRoomPage previewHomework={getStudentExamHomeworkMock()} />
    }

    return <StudentExamRoomPage />
}
