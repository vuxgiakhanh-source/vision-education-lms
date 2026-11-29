import { api } from '../../../../lib/axios'
import { authenticatedApi } from '../../../auth/session/authenticatedApi'

const studentExams = '/student/exams'
const deviceStorageKey = 'lms-exam-device-id'
let temporaryDeviceId: string | undefined

export type StudentExam = {
    exam_id: number
    title: string
    opens_at: string
    closes_at: string
    duration_minutes: number
    state: 'upcoming' | 'open' | 'in_progress' | 'submitted' | 'closed'
    receipt_code: string | null
}

export type StudentAnswer = string | Record<string, boolean>
export type StudentAnswers = Record<string, StudentAnswer>

export type StudentQuestionBlock = { kind: 'text' | 'formula' | 'image'; text: string; latex: string; ref?: string }
export type StudentQuestion = {
    id: string
    number: number
    type: 'multiple_choice' | 'true_false' | 'short_answer'
    options?: string[] | null
    statements?: string[] | null
    page?: number | null
    content?: { stem: StudentQuestionBlock[]; options: Record<string, StudentQuestionBlock[]>; edits: Record<string, string> } | null
}

type AttemptState = {
    attempt_id: number
    attempt_token: string
    status: string
    started_at?: string
    deadline_at: string
    server_now: string
    answers: StudentAnswers
    answers_version: number
    write_epoch: number | null
    takeover_required: boolean
    receipt_code: string | null
}

export type StartedExam = AttemptState & {
    paper: { kind: 'pdf' | 'structured'; title: string; has_file: boolean; sections: { title: string; questions: StudentQuestion[] }[] }
}

function getDeviceId(): string {
    try {
        const saved = localStorage.getItem(deviceStorageKey)
        if (saved && saved.length >= 8 && saved.length <= 64) return saved
        temporaryDeviceId ??= crypto.randomUUID()
        localStorage.setItem(deviceStorageKey, temporaryDeviceId)
        return temporaryDeviceId
    } catch {
        // Nếu trình duyệt chặn storage, giữ cùng ID trong phiên trang hiện tại.
        temporaryDeviceId ??= crypto.randomUUID()
        return temporaryDeviceId
    }
}

export async function listStudentExams(signal: AbortSignal): Promise<StudentExam[]> {
    const { data } = await authenticatedApi.get<StudentExam[]>(studentExams, { signal })
    return data
}

export async function startStudentExam(examId: number, signal: AbortSignal): Promise<StartedExam> {
    const { data } = await authenticatedApi.post<StartedExam>(
        `${studentExams}/${examId}/start`, { device_id: getDeviceId() }, { signal },
    )
    return data
}

export async function loadStudentExamPdf(attemptId: number, attemptToken: string, signal: AbortSignal): Promise<Blob> {
    // Đường tải đề cần token lượt thi. Client xác thực chung sẽ gắn token đăng nhập thay thế.
    const { data } = await api.get<Blob>(`${studentExams}/attempts/${attemptId}/paper-file`, {
        headers: { Authorization: `Bearer ${attemptToken}` },
        responseType: 'blob',
        signal,
    })
    if (data.size === 0 || data.type.split(';')[0] !== 'application/pdf') {
        throw new Error('Máy chủ chưa trả tệp PDF hợp lệ.')
    }
    return data
}

export async function loadStudentExamImage(attemptId: number, attemptToken: string, reference: string, signal: AbortSignal) {
    const { data } = await api.get<Blob>(`${studentExams}/attempts/${attemptId}/paper-image`, {
        headers: { Authorization: `Bearer ${attemptToken}` },
        params: { reference },
        responseType: 'blob',
        signal,
    })
    return data
}

export async function saveStudentAnswers(attemptId: number, token: string, epoch: number, version: number, answers: StudentAnswers) {
    return (await api.put<{ answers_version: number; deadline_at: string; server_now: string; attempt_token: string | null }>(
        `${studentExams}/attempts/${attemptId}/answers`,
        { epoch, base_version: version, answers },
        { headers: { Authorization: `Bearer ${token}` } },
    )).data
}

export async function submitStudentAnswers(attemptId: number, token: string, epoch: number, requestId: string, answers: StudentAnswers) {
    return (await api.post<{ receipt_code: string; late: boolean }>(
        `${studentExams}/attempts/${attemptId}/submit`,
        { epoch, request_id: requestId, answers },
        { headers: { Authorization: `Bearer ${token}` } },
    )).data
}

export async function takeOverStudentAttempt(attemptId: number, token: string) {
    return (await api.post<AttemptState>(`${studentExams}/attempts/${attemptId}/take-over`,
        { device_id: getDeviceId() }, { headers: { Authorization: `Bearer ${token}` } },
    )).data
}
