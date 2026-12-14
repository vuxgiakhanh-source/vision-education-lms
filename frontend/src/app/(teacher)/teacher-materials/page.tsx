import { TeacherMaterialsPage } from '../../../features/teacher/materials/pages/TeacherMaterialsPage'

export default async function MaterialsPage({ searchParams }: { searchParams: Promise<{ tab?: string | string[]; q?: string | string[] }> }) {
    const { tab, q } = await searchParams
    return <TeacherMaterialsPage initialQuery={typeof q === 'string' ? q : ''} tab={tab === 'papers' || tab === 'questions' ? tab : 'documents'} />
}
