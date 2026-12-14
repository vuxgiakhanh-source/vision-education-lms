import { scoreFormat } from '../../../../lib/score'
import type { ExamMonitorStudent } from '../overview/services/publishedExamService'

export const examProgressGroups = [
    { value: 'submitted', label: 'Đã nộp' },
    { value: 'in_progress', label: 'Đang thi' },
    { value: 'not_started', label: 'Chưa vào' },
] as const

export type ExamProgressGroup = (typeof examProgressGroups)[number]['value']
export type ExamStudentFilter = 'all' | ExamProgressGroup

export function examStudentGroup(state: ExamMonitorStudent['state']): ExamProgressGroup {
    if (state === 'auto_submitted') return 'submitted'
    if (state === 'disconnected') return 'in_progress'
    return state
}

export function parseExamStudentFilter(value: unknown): ExamStudentFilter {
    return examProgressGroups.find(group => group.value === value)?.value ?? 'all'
}

export const examScoreNumber = scoreFormat
