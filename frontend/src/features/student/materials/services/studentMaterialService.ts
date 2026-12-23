import { readStudentLive } from '../../studentLiveReads'
import { authenticatedApi } from '../../../auth/session/authenticatedApi'

export type StudentMaterial = {
    id: number
    grade: number
    name: string
    description: string
    kind: 'lesson' | 'exercise' | 'review' | 'summary' | 'other'
    teaching_week: number | null
    topic: string | null
    is_reference: boolean
    size_bytes?: number
    updated_at: string
}

export type StudentMaterialLibrary = {
    grade: number | null
    materials: StudentMaterial[]
    folders?: { id: string; name: string; parent: string }[]
    assignments?: Record<string, string>
}

const url = '/student/materials'

export async function getStudentMaterials(signal: AbortSignal) {
    return readStudentLive('materials', () =>
        authenticatedApi.get<StudentMaterialLibrary>(url, { signal }).then(({ data }) => data), signal)
}

export async function downloadStudentMaterial(material: StudentMaterial) {
    const { data } = await authenticatedApi.get<Blob>(`${url}/${material.id}/content`, { responseType: 'blob', timeout: 300_000 })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(data)
    link.download = material.name
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(link.href), 30_000)
}
