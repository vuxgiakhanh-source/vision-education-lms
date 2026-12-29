import type { UserRole } from '../../auth/me/types/meTypes'

export const sections = ['overview', 'online', 'accounts', 'security', 'monitor', 'journal', 'operations', 'settings', 'archive'] as const
export type Section = (typeof sections)[number]
export const names = {
    admin: 'Super Admin',
    teacher: 'Giáo viên',
    teaching_assistant: 'Trợ giảng',
    student: 'Học sinh',
}
export type Rights = { accounts: boolean; manage: boolean; journal: boolean }
export type Access = Rights & { root: boolean; name: string }
export type Alert = { at: string; message: string }
export type SecurityEvent = Alert & { key: string; kind: 'login' | 'denied' | 'rights'; actor?: number; target?: string }
export type Summary = {
    at: string
    total: number
    students: number
    studying: number
    online: number
    rooms: number
    by_role: Record<string, number>
    active_roles: Record<string, number>
    previous_roles: Record<string, number>
    groups: Record<string, number>
    today: [number, string]
    peak: [number, string]
    points: [string, number][]
    activity: number[]
    previous: number[]
    alerts: Alert[] | null
}
export type Account = {
    id: number
    name: string
    phone: string
    role: UserRole
    version: number
    active: boolean
    online: boolean
    last: string | null
    created: string | null
    grade: number | null
    classroom: string | null
    sessions: { id: number; created: string; expires: string }[]
}
export type OnlineData = {
    at: string
    users: (Pick<Account, 'id' | 'name' | 'role' | 'classroom'> & {
        device: string
        browser: string
        area: string
        seconds: number | null
        seen: string | null
        ip: string | null
        login: string | null
        sessions: number
        gaps: string[]
    })[]
    points: [string, number][]
    arrivals: number[]
    departures: number[]
}
export type Entry = {
    id: number
    at: string
    name: string | null
    actor: number | null
    role: UserRole | null
    area: string
    action: string
    target: string
    ip: string | null
    trace?: string | null
    status: number
    changes: Record<string, [unknown, unknown]>
}
export type Journal = { items: Entry[]; total: number; counts: Record<string, number> }
type Sample = {
    alerts?: string[]
    at: string
    latency: number | null
    requests: number | null
    streams: number | null
    errors: number | null
    cpu: number | null
    memory: number | null
    memory_total?: number
    memory_used?: number
    vcpus?: number | null
    disk: number
    sweeper: boolean
    workers: number
}
export type System = {
    data: Sample & {
        security?: SecurityEvent[]
        sweeperAt?: string | null
        capacity: number
        used: number
        db_ms: number
        connections?: number
        limit?: number
        storage: number[]
        overdue: number
    }
    samples: Sample[]
    alerts: Alert[]
    history: Alert[]
    security_history?: SecurityEvent[]
    security_stale?: boolean
}
export type Options = {
    name: string
    teacher: string
    contact: string
    address: string
    student_days: number
    staff_hours: number
    sessions: number
    notice: string
    maintenance: boolean
    start: string | null
    end: string | null
    material_mb: number
    exam_mb: number
    teacher_rights: Rights
    assistant_rights: Rights
    cpu: number
    memory: number
    disk: number
    latency: number
    errors: number
    sweeper: number
}
export type Settings = { version: number; data: Options }
