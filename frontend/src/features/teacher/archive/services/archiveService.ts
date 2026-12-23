import { authenticatedApi } from '../../../auth/session/authenticatedApi'
import { scoreFormat } from '../../../../lib/score'
import { searchText } from '../../../../lib/text'

export type Pupil = {
    id: number
    name: string
    phone: string
    score: number | null
    attendance: number | null
}
export type Course = {
    id: number
    name: string
    start: string
    end: string
    grade: number
    size: number
    lessons: number
    score: number | null
    attendance: number | null
    students: Pupil[]
}

export type Former = Pick<Pupil, 'id' | 'name' | 'phone'> & {
    grade: number
    locked: boolean
    can_unlock: boolean
    finished: boolean
    withdrawn: boolean
    current: string | null
    version: number
    enrollment_version: number
}

const base = '/teacher/archive/students'
export async function getArchive(signal: AbortSignal) {
    const [courses, students] = await Promise.all([
        authenticatedApi.get<Course[]>('/teacher/archive', { signal }),
        authenticatedApi.get<Former[]>(base, { signal }),
    ])
    return { courses: courses.data, students: students.data }
}

export async function placement(id: number) {
    return (await authenticatedApi.get<import('../../students/services/studentEnrollmentService').Enrollment>(
        base + '/' + id + '/enrollment')).data
}

export async function updateStudent(student: Former, action: 'unlock' | 'assign' | 'resume' | 'promote', target?: number) {
    const url = base + '/' + student.id
    const { version, enrollment_version } = student
    if (action === 'promote') {
        const result = await authenticatedApi.post<{ temporary_password: string }>(
            '/admin/accounts/' + student.id + '/promote', null, { params: { version, enrollment_version } })
        return result.data.temporary_password
    }
    if (action === 'unlock') {
        await authenticatedApi.post(url + '/unlock', null, { params: { version } })
    } else {
        await authenticatedApi.post(url + '/enrollment', {
            action, version: enrollment_version, enrollment_id: null, class_id: target,
        })
    }
}
export const statuses = (p: Former) => [p.locked && 'Đã khóa', p.withdrawn && 'Đã nghỉ học', p.finished && 'Đã học xong']
    .filter(Boolean).join(' · ')

export function years(c: Course) {
    const start = c.start.slice(0, 4)
    const end = c.end.slice(0, 4)
    return start === end ? start : start + ' – ' + end
}
export const dateText = (day: string) => day.split('-').reverse().join('/')
export const numberText = (n: number | null, suffix = '') => n == null ? '—' : scoreFormat.format(n) + suffix
export const masked = (phone: string) => phone.length > 6 ? phone.slice(0, 4) + '***' + phone.slice(-3) : '••••'
export function matches(p: Pick<Pupil, 'id' | 'name' | 'phone'>, query: string) {
    const digits = query.replace(/[ .()-]/g, '')
    return 'hs' + p.id === query || searchText(p.name).includes(query) || (/^\d{3,}$/.test(digits) && p.phone.includes(digits))
}
export type Sheet = { name: string; headers: string[]; rows: (string | number | null)[][] }
export async function saveWorkbook(sheet: Sheet) {
    const { default: write } = await import('write-excel-file/browser')
    await write([{
        sheet: sheet.name, stickyRowsCount: 1,
        columns: sheet.headers.map((label, i) => ({ width: i === 0 ? 32 : Math.max(18, label.length + 4) })),
        data: [
            sheet.headers.map(value => ({ value, fontWeight: 'bold' as const, backgroundColor: '#EAF1FB' as const })),
            ...sheet.rows.map(row => row.map(value => value ?? '—')),
        ],
    }]).toFile('Lưu trữ - ' + sheet.name + '.xlsx')
}
