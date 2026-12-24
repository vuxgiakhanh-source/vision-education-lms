import { Suspense } from 'react'
import { StudentExamRoomPage } from '../../../features/student/exams/room/pages/StudentExamRoomPage'

export default function StudentExamsRoute() {
    return <Suspense fallback={<p role="status">Đang tải phòng thi…</p>}>
        <StudentExamRoomPage />
    </Suspense>
}
