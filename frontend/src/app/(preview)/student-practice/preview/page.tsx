import { notFound } from 'next/navigation'
import { StudentDashboardLayout } from '../../../../components/layout/student/StudentDashboardLayout'
import StudentPractice from '../../../../features/student/practice/StudentPractice'

export default function PracticePreview() {
  if (process.env.NODE_ENV !== 'development') notFound()
  return <StudentDashboardLayout user={{ name: 'Test User' }}><StudentPractice /></StudentDashboardLayout>
}
