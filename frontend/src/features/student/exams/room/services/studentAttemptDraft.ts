import type { StartedExam, StudentAnswers } from '../types/studentExamRoomTypes'

export type StudentAttemptDraft = {
    epoch: number
    version: number
    answers: StudentAnswers
    sent: StudentAnswers | null
    previous?: StudentAnswers
}

function sameAnswers(first: StudentAnswers, second: StudentAnswers) {
    return Object.keys(first).length === Object.keys(second).length &&
        Object.entries(first).every(([question, value]) => {
            const other = second[question]
            if (typeof value === 'string' || !other || typeof other === 'string') return value === other
            return Object.keys(value).length === Object.keys(other).length &&
                Object.entries(value).every(([key, checked]) => other[key] === checked)
        })
}

export function readStudentAttemptDraft(key: string, started: StartedExam): StudentAttemptDraft | null {
    if (started.status !== 'in_progress' || started.write_epoch === null || started.takeover_required) return null
    try {
        const raw = sessionStorage.getItem(key)
        if (!raw) return null
        const draft = JSON.parse(raw) as StudentAttemptDraft
        if (draft.epoch !== started.write_epoch || !draft.answers || typeof draft.answers !== 'object') return null
        if (draft.version === started.answers_version) return draft
        // Nếu phản hồi bị mất, máy chủ có thể đã nhận bản đang gửi trước khi tải lại.
        const advanced = started.answers_version - draft.version
        const receivedLast = draft.sent && sameAnswers(draft.sent, started.answers)
        const receivedPrevious = draft.previous && sameAnswers(draft.previous, started.answers)
        if ((advanced === 1 && (receivedLast || receivedPrevious)) ||
            (advanced === 2 && draft.previous && receivedLast)) {
            if (sameAnswers(draft.answers, started.answers)) {
                writeStudentAttemptDraft(key, null)
                return null
            }
            return { ...draft, version: started.answers_version, sent: null, previous: undefined }
        }
    } catch {
        // Trình duyệt chặn lưu trữ hoặc bản lưu không đọc được.
    }
    return null
}

export function writeStudentAttemptDraft(key: string, draft: StudentAttemptDraft | null) {
    try {
        if (draft) sessionStorage.setItem(key, JSON.stringify(draft))
        else sessionStorage.removeItem(key)
        return true
    } catch {
        return false
    }
}
