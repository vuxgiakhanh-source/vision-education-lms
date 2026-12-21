import { StudentMaterialsPage } from '../../../features/student/materials/pages/StudentMaterialsPage'

export default async function StudentMaterialsRoute({ searchParams }: { searchParams: Promise<{ tab?: string | string[]; week?: string }> }) {
  const { tab, week } = await searchParams
  return <StudentMaterialsPage week={typeof week === 'string' && /^[1-9][0-9]*$/.test(week) ? week : undefined} tab={tab === 'reference' ? 'reference' : 'documents'} />
}
