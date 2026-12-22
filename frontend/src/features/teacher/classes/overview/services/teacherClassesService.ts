import { authenticatedApi } from '../../../../auth/session/authenticatedApi'
import type { WeeklySchedule } from '../../components/TeacherWeeklyScheduleFields'
import type { ClassSetup } from '../../create/types/classSetup'

export type ClassOverview = {
    id: number
    name: string
    grade: number
    capacity: number
    students: number
    lessons: number
    status: 'upcoming' | 'active' | 'live' | 'ended'
    schedule: string[]
    first_date: string | null
}

const url = '/teacher/classes'

export async function getClasses(signal: AbortSignal) {
    return (await authenticatedApi.get<ClassOverview[]>(url, { signal })).data
}

export async function createTeacherClass(setup: ClassSetup) {
    const { title, grade, capacity, weeklySlots, firstDate, lastDate } = setup
    const { data } = await authenticatedApi.post<{ id: number }>(url, {
        title, grade, capacity, assistant_id: setup.assistantId, weekly_slots: weeklySlots, first_date: firstDate, last_date: lastDate || null,
    })
    return data.id
}

/** Nối thêm buổi sau buổi cuối của lớp. Trả về số buổi đã thêm, 0 nếu các buổi này đã có. */
export async function addClassSessions(id: number, { weeklySlots, firstDate, lastDate }: WeeklySchedule) {
    const { data } = await authenticatedApi.post<{ added_sessions: number }>(`${url}/${id}/sessions`, {
        weekly_slots: weeklySlots, first_date: firstDate, last_date: lastDate || null,
    })
    return data.added_sessions
}

/** `previous` là giá trị lúc mở hộp Cài đặt; backend từ chối nếu lớp đã bị sửa ở tab khác. */
export async function updateTeacherClass(id: number, change: { title: string; capacity: number },
    previous: { title: string; capacity: number }) {
    await authenticatedApi.put(`${url}/${id}`, {
        ...change, previous_title: previous.title, previous_capacity: previous.capacity,
    })
}

export type EndClassResult = { cancelled_sessions: number; released_students: number; returned_transfers: number }

export async function endTeacherClass(id: number) {
    return (await authenticatedApi.put<EndClassResult>(`${url}/${id}/end`)).data
}
