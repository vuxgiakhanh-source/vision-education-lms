import { downloadBlob } from '../../../../../lib/downloadBlob'
import { authenticatedApi } from '../../../../auth/session/authenticatedApi'
import type { AttendanceStatus } from '../types/attendancePreview'
import { toTeacherSessionRecord } from '../../../sessions/services/teacherSessionService'
import type { TeachingSessionResponse } from '../../../sessions/types/teacherSessionTypes'

export type TeacherAttendanceClass = { id: number; name: string; grade: number }

export async function getTeacherAttendanceClasses(signal: AbortSignal): Promise<TeacherAttendanceClass[]> {
    const { data } = await authenticatedApi.get<TeacherAttendanceClass[]>('/teacher/classes/attendance', { signal })
    return data
}

export async function getTeacherClassAttendanceSchedule(classId: number, signal: AbortSignal) {
    const { data } = await authenticatedApi.get<{
        default_session_id: number | null
        sessions: TeachingSessionResponse[]
    }>(`/teacher/classes/${classId}/attendance/sessions`, { signal })
    return { defaultSessionId: data.default_session_id, sessions: data.sessions.map(toTeacherSessionRecord) }
}

export type AttendanceStudent = {
    student_id: number
    full_name: string
    date_of_birth: string | null
    note: string | null
    assignment: 'assigned' | 'transferred_in' | 'transferred_out'
    present: boolean
    absent: boolean
    destination: string | null
    destination_session_id: number | null
    can_mark_after_close: boolean
    removal_id: string | null
    previous_session_label: string | null
}

export type SessionAttendance = {
    session_id: number
    can_mark: boolean
    can_add: boolean
    /** Trợ giảng chính xem buổi đã đổi ca hoặc nhờ làm thay: tên người đang phụ trách điểm danh. */
    handled_by?: string | null
    students: AttendanceStudent[]
    closed_at: string | null
    note: string | null
}

export type AttendanceTransferOption = { session_id: number; label: string; starts_at: string; ends_at: string; closed: boolean }
export type AttendanceTransferOptions = { original_session_id: number; options: AttendanceTransferOption[]; present_in_current_session: boolean }

export type AttendanceAdditionCandidate = {
    student_id: number
    full_name: string
    origins: AttendanceAdditionOrigin[]
    attended_sessions: AttendanceTransferOption[]
}

export type AttendanceAdditionOrigin = {
    original_session_id: number
    original_session_label: string
    current_session_id: number
    current_session_label: string
}

function attendancePath(sessionId: number) {
    return '/teacher/sessions/' + sessionId + '/attendance'
}

export async function getAttendanceAdditionCandidates(sessionId: number, signal: AbortSignal) {
    const { data } = await authenticatedApi.get<AttendanceAdditionCandidate[]>(attendancePath(sessionId) + '/addition-candidates', { signal })
    return data
}

export async function addAttendanceStudent(sessionId: number, candidate: AttendanceAdditionCandidate, origin: AttendanceAdditionOrigin, acknowledged: boolean) {
    await authenticatedApi.put(attendancePath(sessionId) + '/' + candidate.student_id + '/addition', {
        original_session_id: origin.original_session_id,
        expected_current_session_id: origin.current_session_id,
        acknowledged_session_ids: acknowledged ? candidate.attended_sessions.map(session => session.session_id) : [],
    })
}

export async function removeAttendanceStudent(sessionId: number, studentId: number, removalId: string) {
    await authenticatedApi.delete(attendancePath(sessionId) + '/' + studentId + '/addition/' + removalId)
}

export async function getTeacherAttendance(sessionId: number, signal: AbortSignal): Promise<SessionAttendance> {
    const { data } = await authenticatedApi.get<SessionAttendance>(attendancePath(sessionId), { signal })
    return data
}

export async function saveTeacherAttendanceNote(sessionId: number, note: string) {
    await authenticatedApi.put(attendancePath(sessionId) + '/note', { note })
}

export async function saveTeacherAttendanceStudentNote(sessionId: number, studentId: number, note: string) {
    await authenticatedApi.put(`${attendancePath(sessionId)}/${studentId}/note`, { note })
}

export async function streamTeacherAttendance(
    sessionId: number, signal: AbortSignal, onSnapshot: (snapshot: SessionAttendance) => void,
) {
    const response = await authenticatedApi.get<ReadableStream<Uint8Array>>(attendancePath(sessionId) + '/stream', {
        signal, adapter: 'fetch', responseType: 'stream', timeout: 45_000,
    })
    const reader = response.data.getReader()
    const decoder = new TextDecoder()
    try {
        if (!String(response.headers['content-type']).startsWith('text/event-stream')) {
            throw new Error('Unexpected attendance stream response')
        }
        let buffer = ''
        while (!signal.aborted) {
            const { done, value } = await reader.read()
            if (done) break
            buffer += decoder.decode(value, { stream: true })
            let end = buffer.indexOf('\n\n')
            while (end !== -1) {
                const event = buffer.slice(0, end)
                buffer = buffer.slice(end + 2)
                if (event.startsWith('data: ')) onSnapshot(JSON.parse(event.slice(6)) as SessionAttendance)
                end = buffer.indexOf('\n\n')
            }
        }
    } finally {
        await reader.cancel().catch(() => undefined)
    }
}

export async function setTeacherAttendanceStatus(sessionId: number, studentId: number, status: AttendanceStatus) {
    await authenticatedApi.put(attendancePath(sessionId) + '/' + studentId + '/status', { status })
}

export async function getTeacherTransferOptions(sessionId: number, studentId: number, signal: AbortSignal, originalSessionId?: number) {
    const { data } = await authenticatedApi.get<AttendanceTransferOptions>(attendancePath(sessionId) + '/' + studentId + '/transfer-options', {
        signal,
        params: { allow_present_correction: true, allow_ended_sessions: true, original_session_id: originalSessionId },
    })
    return data
}

export async function transferTeacherAttendanceStudent(sessionId: number, studentId: number, originalId: number, target: AttendanceTransferOption, clearCurrentPresence: boolean) {
    await authenticatedApi.put(attendancePath(sessionId) + '/' + studentId + '/transfer', {
        original_session_id: originalId,
        target_session_id: target.session_id,
        expected_target_starts_at: target.starts_at,
        expected_target_ends_at: target.ends_at,
        clear_current_presence: clearCurrentPresence,
        allow_ended_sessions: true,
    })
}

/** Tải bảng điểm danh một tháng (YYYY-MM) của lớp về máy dưới dạng Excel. */
export async function downloadClassAttendanceMonth(classId: number, className: string, month: string) {
    const { data } = await authenticatedApi.get<Blob>(`/teacher/classes/${classId}/attendance/export`, {
        params: { month }, responseType: 'blob', timeout: 60_000,
    })
    downloadBlob(data, `Diem-danh ${className.replace(/[\\/:*?"<>|]/g, '-')} ${month}.xlsx`)
}
