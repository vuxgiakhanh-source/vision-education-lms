import { StudentMaterialsPage } from '../../../features/student/materials/pages/StudentMaterialsPage'

export default async function StudentMaterialsRoute({ searchParams }: { searchParams: Promise<{ tab?: string | string[] }> }) {
  const { tab } = await searchParams
  return <StudentMaterialsPage tab={tab === 'reference' ? 'reference' : 'documents'} />
}
