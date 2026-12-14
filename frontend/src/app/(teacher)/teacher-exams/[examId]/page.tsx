import { notFound } from 'next/navigation'
import { TeacherExamDetails } from '../../../../features/teacher/exams/detail/pages/TeacherExamDetails'
import { parseExamStudentFilter } from '../../../../features/teacher/exams/detail/teacherExamStatus'

export default async function TeacherExamDetailsPage({ params, searchParams }: {
    params: Promise<{ examId: string }>
    searchParams: Promise<{ tab?: string; status?: string | string[]; student?: string; edit?: string }>
}) {
    const [{ examId }, { tab, status, student, edit }] = await Promise.all([params, searchParams])
    const id = Number(examId)
    if (!/^\d+$/.test(examId) || !Number.isSafeInteger(id) || id < 1) notFound()

    const view = tab === 'overview' || tab === 'results' || tab === 'settings' ? tab : 'students'
    const studentId = Number(student)
    return <TeacherExamDetails key={id} examId={id} view={view} studentFilter={parseExamStudentFilter(status)}
        editAnswers={view === 'settings' && edit === 'answers'}
        settingsStudent={Number.isSafeInteger(studentId) && studentId > 0 ? studentId : undefined} />
}
