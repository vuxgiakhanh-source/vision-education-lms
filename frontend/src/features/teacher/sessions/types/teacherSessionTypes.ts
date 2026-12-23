export type TeachingShift = 'morning' | 'afternoon' | 'evening'

export const teachingShiftIds: readonly TeachingShift[] = ['morning', 'afternoon', 'evening']

export const teachingShifts = {
    morning: { label: 'Ca 1 · Sáng', hours: ['07:30', '10:30'] },
    afternoon: { label: 'Ca 2 · Chiều', hours: ['14:00', '17:00'] },
    evening: { label: 'Ca 3 · Tối', hours: ['18:00', '21:00'] },
} as const

export type TeachingSlot = {
    date: string
    shift: TeachingShift
}

export type TeacherSessionDetails = {
    className: string
    classId?: number
    grade?: number
    date: string
    timeRange: string
    teachingWeek?: number
    topic: string
    outline?: string[]
    materials?: { kind: string; name: string; size: string }[]
}

export type TeacherSessionRecord = TeacherSessionDetails & {
    duty?: 'cover' | 'swap' | 'primary'
    id: number
    startsAt: string
    endsAt: string
}

export type TeachingSessionResponse = {
    duty?: TeacherSessionRecord['duty']
    id: number
    class_id: number
    class_name: string
    grade?: number
    topic: string
    teaching_week: number | null
    starts_at: string
    ends_at: string
}
