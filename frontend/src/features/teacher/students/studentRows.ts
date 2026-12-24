import type { StudentPreview } from './types/studentPreview'
export const unassigned = 'Chưa xếp lớp'
export const empty = { percent: null, score: '—', alert: false }
export type Row = {
    birthDate?: string | null
    absenceReason?: string
    scoreWarning?: boolean
    studyStatus: 'Đang học' | 'Chưa xếp lớp' | 'Đã học xong' | 'Đã nghỉ học'
    profile: StudentPreview
    id: string
    name: string
    group: string
    classroom?: { id: string; grade: number }
    percent: number | null
    score: string
    alert: boolean
}
