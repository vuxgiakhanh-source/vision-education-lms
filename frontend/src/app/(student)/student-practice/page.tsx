import StudentPractice from '../../../features/student/practice/pages/StudentPractice'

export default async function StudentPracticePage({ searchParams }: { searchParams: Promise<{ source?: string }> }) {
  const { source } = await searchParams
  return <StudentPractice key={source} fromTeacher={source === 'teacher'} />
}
