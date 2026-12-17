import type { TeacherSessionRecord } from '../../sessions/types/teacherSessionTypes'
import type { TeachingShift } from '../../sessions/types/teacherSessionTypes'

export type TeacherSession = TeacherSessionRecord & {
    shift: TeachingShift
}


