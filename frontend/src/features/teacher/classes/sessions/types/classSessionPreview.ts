import type { TeacherSessionRecord } from '../../../sessions/services/teacherSessionService'

export type ClassSessionPreview = TeacherSessionRecord & {
    owner: string
    state: 'upcoming' | 'live' | 'past'
    week: string
}
