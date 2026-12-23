import { authenticatedApi } from '../../../../auth/session/authenticatedApi'
import { randomUuid } from '../../../../../lib/randomUuid'
import type { TeachingSlot } from '../../../sessions/types/teacherSessionTypes'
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
/** Mỗi lần mở hộp thêm buổi giữ một bộ mã. Gửi lại đúng nội dung thì dùng lại mã cũ để backend không thêm buổi lần nữa. */
export type AddRequests = Map<string, string>

function requestFor(requests: AddRequests, body: object) {
    const key = JSON.stringify(body)
    const id = requests.get(key) ?? randomUuid()
    requests.set(key, id)
    return { ...body, request_id: id }
}

export async function addClassSessions(id: number, { weeklySlots, firstDate, lastDate }: WeeklySchedule, requests: AddRequests) {
    const { data } = await authenticatedApi.post<{ added_sessions: number }>(`${url}/${id}/sessions`, requestFor(requests, {
        weekly_slots: weeklySlots, first_date: firstDate, last_date: lastDate || null,
    }))
    return data.added_sessions
}

/** `previous` là giá trị lúc mở hộp Cài đặt; backend từ chối nếu lớp đã bị sửa ở tab khác. */
export async function updateTeacherClass(id: number, change: { title: string; capacity: number; assistant_id?: number; previous_assistant_id?: number | null; grade?: number; previous_grade?: number },
    previous: { title: string; capacity: number }) {
    await authenticatedApi.put(`${url}/${id}`, {
        ...change, previous_title: previous.title, previous_capacity: previous.capacity,
    })
}

export type EndClassResult = { cancelled_sessions: number; released_students: number; returned_transfers: number }

export type EndPlan = {
    name: string
    grade: number
    revision: string
    upcoming: number
    students: { id: number; name: string }[]
    targets: { id: number; name: string; students: number; capacity: number }[]
}

export type EndChoice = 'finished' | 'unplaced' | number
export type EndReason = 'merge' | 'finished'

export async function readEndPlan(id: number, signal: AbortSignal) {
    return (await authenticatedApi.get<EndPlan>(`${url}/${id}/end-preview`, { signal })).data
}

export async function endTeacherClass(id: number, plan: EndPlan, reason: EndReason, choices: EndChoice[]) {
    const decisions = plan.students.map(({ id }, i) => {
        const choice = choices[i]
        return typeof choice === 'number' ? { id, outcome: 'transfer', target: choice } : { id, outcome: choice }
    })
    return (await authenticatedApi.put<EndClassResult>(`${url}/${id}/end`, {
        revision: plan.revision, reason, decisions,
    })).data
}

export type SlotOption = { id: number; name: string; grade: number; week: number; shifts_later: boolean }

export async function getSlotOptions(slot: TeachingSlot, signal: AbortSignal) {
    return (await authenticatedApi.get<SlotOption[]>(url + '/slot/options', {
        params: { day: slot.date, shift: slot.shift }, signal,
    })).data
}

export async function insertClassLesson(slot: TeachingSlot, option: SlotOption, requests: AddRequests) {
    const { data } = await authenticatedApi.post<{ added_sessions: number }>(url + '/' + option.id + '/sessions/insert', requestFor(requests, {
        day: slot.date, shift: slot.shift, expected_week: option.week, shifts_later: option.shifts_later,
    }))
    return data.added_sessions
}

export type RecurringSlot = WeeklySchedule['weeklySlots'][number] & { source?: string }
export type WeeklyState = {
    revision: string
    today: string
    end: string | null
    exceptions: number
    slots: (RecurringSlot & { first: string; last: string; count: number })[]
}
export type WeeklyChange = {
    revision: string
    first: string
    last: string
    mode: 'append' | 'edit'
    slots: RecurringSlot[]
}
export type WeeklyResult = { added: number; moved: number; removed: number; renumbered: number; details: string[] }

export async function readWeekly(id: number, signal: AbortSignal) {
    return (await authenticatedApi.get<WeeklyState>(`${url}/${id}/weekly`, { signal })).data
}

export async function previewWeekly(id: number, change: WeeklyChange, signal: AbortSignal) {
    return (await authenticatedApi.post<WeeklyResult>(`${url}/${id}/weekly/preview`, change, { signal })).data
}

/** Cùng một nội dung giữ cùng `request_id`: bấm lưu lại sau khi mất phản hồi nhận kết quả lần trước, không báo lịch đã đổi. */
export async function saveWeekly(id: number, change: WeeklyChange, requests: AddRequests) {
    return (await authenticatedApi.put<WeeklyResult>(`${url}/${id}/weekly`, requestFor(requests, change))).data
}

export type RestoreClassResult = { restored_sessions: number; skipped_sessions: number; returned_students: number }

/** Lát 4.3: mở lại lớp kết thúc nhầm; máy chủ chặn nếu học sinh đã vào lớp khác hoặc trùng lịch. */
export async function restoreTeacherClass(id: number) {
    return (await authenticatedApi.post<RestoreClassResult>(`${url}/${id}/restore`)).data
}
