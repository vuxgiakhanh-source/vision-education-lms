import type { UserRole } from '../me/types/meTypes'

export function dashboardPath(role: UserRole | undefined) {
    if (role === 'admin') return '/admin'
    if (role === 'teacher' || role === 'teaching_assistant') return '/teacher-dashboard'
    if (role === 'student') return '/student-dashboard'
}
