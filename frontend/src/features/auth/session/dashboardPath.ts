import type { UserRole } from '../me/types/meTypes'

export function dashboardPath(role: UserRole | undefined) {
    if (role === 'admin' || role === 'teaching_assistant') return '/admin'
    if (role === 'teacher') return '/teacher-dashboard'
    if (role === 'student') return '/student-dashboard'
}
