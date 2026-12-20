import { notFound } from 'next/navigation'
import { StudentPracticeRoomPage } from '../../../../../features/student/practice/pages/StudentPracticeRoomPage'

export default async function StudentPracticeAttemptRoute({ params }: { params: Promise<{ attemptId: string }> }) {
    const { attemptId } = await params
    const id = Number(attemptId)
    if (!/^\d+$/.test(attemptId) || !Number.isSafeInteger(id) || id < 1) notFound()
    return <StudentPracticeRoomPage key={id} attemptId={id} />
}
