import { Suspense } from 'react'
import { StudentExamRoomPage } from '../../../features/student/exams/room/pages/StudentExamRoomPage'

export default async function StudentExamsRoute({
    searchParams,
}: {
    searchParams: Promise<{ preview?: string | string[] }>
}) {
    if (process.env.NODE_ENV === 'development' && (await searchParams).preview === '1') {
        const { StudentExamPreview } = await import('../../../features/student/exams/overview/mock/StudentExamPreview')
        return <StudentExamPreview />
    }

    return <Suspense fallback={<p role="status">Đang tải phòng thi…</p>}>
        <StudentExamRoomPage />
    </Suspense>
}
