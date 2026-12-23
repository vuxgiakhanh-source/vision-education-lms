import { isAxiosError } from 'axios'
import { authenticatedApi } from '../../../../auth/session/authenticatedApi'
import type { Scores, Sheet } from '../../../../score-forms/ScoreEntry'

export type ScoreRow = { id: number; name: string; present: boolean; absent: boolean; scores: Scores }
type ScoreFormPermissions = {
    can_add_items: boolean
    can_edit_scores: boolean
    can_close: boolean
    can_delete: boolean
}
export type TeacherSheet = Sheet & {
    rows: ScoreRow[]
    version: number
    marked_students: number
    permissions: ScoreFormPermissions
}
type Version = { version: number; first_item?: number }

const url = (sid: number) => '/teacher/score-forms/' + sid

export function scoreCorrectionUrl(sid: number, studentId: number) {
    return url(sid) + '/students/' + studentId
}

export async function getScoreForm(sid: number, signal: AbortSignal) {
    return (await authenticatedApi.get<TeacherSheet>(url(sid), { signal })).data
}

export function scoreFormLoadError(error: unknown) {
    return isAxiosError(error) && error.response?.status === 404
        ? 'Phiếu nhập điểm chưa khả dụng.' : 'Không tải được phiếu nhập điểm.'
}

export function addScoreItems(sid: number, data: Version & { titles: string[] }) {
    return authenticatedApi.post(url(sid) + '/items', data)
}

export function closeScoreForm(sid: number, data: Version & { present: number[] }) {
    return authenticatedApi.post(url(sid) + '/close', data)
}

export function deleteScoreForm(sid: number, data: Version & { confirmed_students: number }) {
    return authenticatedApi.delete(url(sid), { data })
}

// Lát 4.4: đổi tên cột không đụng điểm; chỉ xóa cột chưa có điểm khi phiếu còn mở.
export function renameScoreItem(sid: number, item: number, data: Version & { title: string }) {
    return authenticatedApi.put(url(sid) + '/items/' + item, data)
}

export function deleteScoreItem(sid: number, item: number, data: Version) {
    return authenticatedApi.delete(url(sid) + '/items/' + item, { data })
}
