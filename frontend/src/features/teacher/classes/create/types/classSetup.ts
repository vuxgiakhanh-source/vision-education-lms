import type { TeachingShift } from '../../../sessions/types/teacherSessionTypes'

export const classGrades = [12, 11, 10] as const
export type ClassGrade = typeof classGrades[number]

export const classWeekdays = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'] as const

export type ClassSetup = {
    title: string
    grade: ClassGrade
    capacity: number
    assistantId?: number
    weeklySlots: { weekday: number; shift: TeachingShift }[]
    firstDate: string
    lastDate: string
}
