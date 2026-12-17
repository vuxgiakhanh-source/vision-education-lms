import type { TeacherSessionRecord } from '../../../sessions/types/teacherSessionTypes'

export type ClassSessionPreview = TeacherSessionRecord & {
    owner: string
    state: 'upcoming' | 'live' | 'past'
    week: string
}
