import { randomUuid } from '../../../../lib/randomUuid'
import { downloadBlob } from '../../../../lib/downloadBlob'
import { isAxiosError } from 'axios'
import { authenticatedApi } from '../../../auth/session/authenticatedApi'
import type { GradeFilePreview } from '../types/gradeFilePreview'
import { materialFolders } from '../../../../components/materials/materialFormatting'

type MaterialResponse = {
    id: number
    grade: number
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

/** Thông tin sửa được sau khi tải lên, đúng hợp đồng PUT /teacher/materials/{id}. */
export type MaterialInfo = Pick<MaterialResponse, 'name' | 'description' | 'kind' | 'teaching_week' | 'topic' | 'is_reference'> & {
    grade: number
}

/** Đọc lại phân loại từ thư mục hệ thống (week:, topic:, reference) của một tài liệu. */
export function materialInfo(doc: GradeFilePreview, grade: number): MaterialInfo {
    const week = doc.folders.find(id => id.startsWith('week:'))
    return {
        name: doc.name, grade: doc.grade ?? grade, kind: doc.kind, description: doc.description,
        teaching_week: week ? Number(week.slice(5)) : null,
        topic: doc.folders.find(id => id.startsWith('topic:'))?.slice(6) ?? null,
        is_reference: doc.folders.includes('reference'),
    }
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
        const saved: MaterialInfo = {
            name: data.name, grade, kind: data.kind, description: data.description,
            teaching_week: data.teaching_week, topic: data.topic, is_reference: data.is_reference,
        }
        await saveMaterial(String(data.id), { ...saved, description }, saved)
    }
    attempt.descriptions.clear()
    attempt.descriptions.add(description)
}

export async function saveMaterial(id: string, next: MaterialInfo, previous: MaterialInfo) {
    await authenticatedApi.put(`${url}/${id}`, { ...next, previous })
}

// Gửi lại đúng mã khi chưa biết lượt thay trước đã lưu hay chưa, để máy chủ không thay hai lần.
const replaceAttempts = new WeakMap<File, string>()

/** Giờ Việt Nam không kèm múi giờ, đúng dạng updated_at máy chủ trả. */
function centerTime(date: Date) {
    return new Date(date.getTime() + 7 * 3_600_000).toISOString().slice(0, 19)
}

/** Thay tệp, giữ id tài liệu. Trả thông tin mới để bước sửa tên dùng làm bản trước. */
export async function replaceMaterialFile(doc: GradeFilePreview, file: File): Promise<MaterialInfo> {
    const uploadId = replaceAttempts.get(file) ?? randomUuid()
    replaceAttempts.set(file, uploadId)
    const body = new FormData()
    body.set('file', file)
    body.set('upload_id', uploadId)
    body.set('previous_updated_at', centerTime(doc.updatedAt))
    const { data } = await authenticatedApi.putForm<MaterialResponse>(`${url}/${doc.id}/content`, body, { timeout: 300_000 })
    return {
        name: data.name, grade: data.grade, kind: data.kind, description: data.description,
        teaching_week: data.teaching_week, topic: data.topic, is_reference: data.is_reference,
    }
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
    if (Array.isArray(detail)) return 'Thông tin chưa hợp lệ. Kiểm tra lại các ô rồi lưu.'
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
        /** Có tệp mới thì thay tệp trước, rồi lưu tên và phân loại so với bản máy chủ vừa trả. */
        async save(doc: GradeFilePreview, next: MaterialInfo, file?: File) {
            let replaced = false
            try {
                const previous = file ? await replaceMaterialFile(doc, file) : materialInfo(doc, grade)
                replaced = Boolean(file)
                await saveMaterial(doc.id, next, previous)
                refresh()
            } catch (error) {
                if (replaced) refresh()
                const reason = materialError(error, 'Chưa lưu được tài liệu. Kiểm tra kết nối rồi thử lại.')
                return replaced ? `Đã thay tệp nhưng chưa lưu tên và phân loại: ${reason}` : reason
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
