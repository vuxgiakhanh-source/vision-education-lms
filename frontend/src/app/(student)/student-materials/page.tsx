import { StudentMaterialsPage } from '../../../features/student/materials/pages/StudentMaterialsPage'

export default async function StudentMaterialsRoute({ searchParams }: { searchParams: Promise<{ tab?: string | string[]; week?: string; q?: string }> }) {
  const { tab, week, q } = await searchParams
  return <StudentMaterialsPage initialQuery={typeof q === 'string' ? q : ''} week={typeof week === 'string' && /^[1-9][0-9]*$/.test(week) ? week : undefined} tab={tab === 'reference' ? 'reference' : 'documents'} />
}
