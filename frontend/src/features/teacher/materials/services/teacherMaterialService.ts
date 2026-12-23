import { randomUuid } from '../../../../lib/randomUuid'
import { downloadBlob } from '../../../../lib/downloadBlob'
import { isAxiosError } from 'axios'
import { authenticatedApi } from '../../../auth/session/authenticatedApi'
import type { GradeFilePreview } from '../types/gradeFilePreview'
import { materialFolders } from '../../../../components/materials/materialFormatting'

type MaterialResponse = {
    id: number
    name: string
    description: string
    kind: string
    teaching_week: number | null
    topic: string | null
    is_reference: boolean
    size_bytes: number
    updated_at: string
}

export type MaterialFields = {
    kind: string
    description: string
    week: string
    topic: string
    reference: boolean
}

const url = '/teacher/materials'
export const materialFileTypes = '.pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.png,.jpg,.jpeg'

// Giữ cùng mã và các mô tả đã gửi khi chưa biết yêu cầu nào được lưu.
const uploadAttempts = new WeakMap<File, { id: string; descriptions: Set<string> }>()

class UploadDescriptionConflict extends Error {}

export async function getGradeMaterials(grade: number, signal: AbortSignal): Promise<GradeFilePreview[]> {
    const { data } = await authenticatedApi.get<MaterialResponse[]>(url, { params: { grade }, signal })
    return data.map(item => ({
        id: String(item.id), grade, name: item.name, description: item.description, kind: item.kind, size: item.size_bytes,
        // Máy chủ trả giờ Việt Nam không kèm múi giờ.
        updatedAt: new Date(`${item.updated_at}+07:00`),
        folders: materialFolders(item.teaching_week, item.topic, item.is_reference),
    }))
}

export async function uploadMaterial(grade: number, file: File, fields: MaterialFields) {
    const attempt = uploadAttempts.get(file) ?? { id: randomUuid(), descriptions: new Set<string>() }
    uploadAttempts.set(file, attempt)
    const description = fields.description.trim()
    attempt.descriptions.add(description)
    const body = new FormData()
    body.set('file', file)
    body.set('upload_id', attempt.id)
    body.set('grade', String(grade))
    body.set('kind', fields.kind)
    body.set('description', description)
    body.set('is_reference', String(fields.reference))
    if (fields.week) body.set('teaching_week', fields.week)
    if (fields.topic) body.set('topic', fields.topic)
    const { data } = await authenticatedApi.postForm<MaterialResponse>(url, body, { timeout: 300_000 })
    if (data.description !== description) {
        if (!attempt.descriptions.has(data.description)) {
            throw new UploadDescriptionConflict('Mô tả đã được sửa ở nơi khác. Mở tài liệu trong kho để kiểm tra trước khi sửa tiếp.')
        }
        await saveMaterialDescription(String(data.id), description, data.description)
    }
    attempt.descriptions.clear()
    attempt.descriptions.add(description)
}

export async function saveMaterialDescription(id: string, description: string, previous: string) {
    await authenticatedApi.put(`${url}/${id}`, { description, previous_description: previous })
}

export async function deleteMaterial(id: string) {
    await authenticatedApi.delete(`${url}/${id}`)
}

export async function downloadMaterial(doc: GradeFilePreview) {
    const { data } = await authenticatedApi.get<Blob>(`${url}/${doc.id}/content`, { responseType: 'blob', timeout: 300_000 })
    downloadBlob(data, doc.name)
}

export function materialError(error: unknown, fallback: string) {
    if (error instanceof UploadDescriptionConflict) return error.message
    const detail = isAxiosError(error) ? error.response?.data?.detail : null
    return typeof detail === 'string' ? detail : fallback
}

export function gradeMaterialActions(grade: number, refresh: () => void) {
    return {
        async upload(files: File[], fields: MaterialFields, targetGrade = grade) {
            let done = 0
            try {
                for (const file of files) {
                    await uploadMaterial(targetGrade, file, fields)
                    done += 1
                }
            } catch (error) {
                const reason = materialError(error, 'Chưa xác nhận được kết quả. Kiểm tra kết nối rồi bấm thêm lại.')
                return `${files[done].name}: ${reason}${done ? ` Đã thêm ${done}/${files.length} tệp; bấm lại sẽ không tạo bản trùng.` : ''}`
            } finally {
                if (done) refresh()
            }
        },
        async save(doc: GradeFilePreview, description: string) {
            try {
                await saveMaterialDescription(doc.id, description, doc.description)
                refresh()
            } catch (error) {
                return materialError(error, 'Chưa lưu được mô tả. Kiểm tra kết nối rồi thử lại.')
            }
        },
        async remove(doc: GradeFilePreview) {
            try {
                await deleteMaterial(doc.id)
                refresh()
            } catch (error) {
                return materialError(error, 'Chưa xóa được tài liệu. Kiểm tra kết nối rồi thử lại.')
            }
        },
        async download(doc: GradeFilePreview) {
            try {
                await downloadMaterial(doc)
            } catch {
                return `Không tải được ${doc.name}. Tải lại trang rồi thử lại.`
            }
        },
    }
}
