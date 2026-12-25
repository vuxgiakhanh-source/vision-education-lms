import { isAxiosError } from 'axios'
import type { ExamKind } from '../../../../../components/exams/examKind'
import { authenticatedApi } from '../../../../auth/session/authenticatedApi'
import { formatCenterDateTime, minutesBetweenCenterTimes } from '../../../../../lib/date'

export type ExamDraftAudience = { class_ids: number[]; student_ids: number[] }

export type ExamAudienceOptions = {
    classes: { id: number; name: string; grade: number }[]
    students: { id: number; full_name: string }[]
}

export type ExamDraftFields = {
    kind: ExamKind
    homework_week: number | null
    homework_mode: 'next_lesson' | 'fixed' | null
    practice_grade: number | null
    practice_tags: string[] | null
    paper_id: number | null
    source_file_id: number | null
    title: string | null
    description: string | null
    opens_at: string | null
    closes_at: string | null
    duration_minutes: number | null
    audience: ExamDraftAudience | null
    show_correct_answers: boolean
    early_entry: boolean
    save_to_bank: boolean
    // Đề Word: đảo câu và phương án. null: cô chưa chọn (hỏi khi mở duyệt đề), khi thi coi như đảo.
    shuffle_questions: boolean | null
    // Cô xác nhận tệp Word sạch và cho học sinh xem cả trang. Backend kiểm điều kiện tệp lúc phát hành.
    page_view: boolean
}

export type ExamDraft = ExamDraftFields & {
    exam_id: number
    version: number
    autosave_key: string | null
    schedule_inputs?: Partial<Record<ScheduleField, string>> | null
}

export type ScheduleField = 'opens_at' | 'closes_at'

export const emptyExamDraft: ExamDraftFields = {
    kind: 'exam',
    homework_week: null,
    homework_mode: null,
    practice_grade: null,
    practice_tags: null,
    paper_id: null,
    source_file_id: null,
    title: null,
    description: null,
    opens_at: null,
    closes_at: null,
    duration_minutes: null,
    audience: null,
    show_correct_answers: false,
    early_entry: true,
    save_to_bank: true,
    shuffle_questions: null,
    page_view: false,
}

const examsUrl = '/teacher/exams'

export async function getExamAudienceOptions(signal: AbortSignal): Promise<ExamAudienceOptions> {
    return (await authenticatedApi.get<ExamAudienceOptions>(`${examsUrl}/audience-options`, { signal })).data
}

export async function listExamDrafts(signal?: AbortSignal): Promise<ExamDraft[]> {
    return (await authenticatedApi.get<ExamDraft[]>(`${examsUrl}/drafts`, { signal })).data
}

export async function getExamDraft(id: number, signal?: AbortSignal): Promise<ExamDraft> {
    return (await authenticatedApi.get<ExamDraft>(`${examsUrl}/${id}`, { signal })).data
}

export async function getExamDraftByKey(key: string, signal: AbortSignal): Promise<ExamDraft> {
    return (
        await authenticatedApi.get<ExamDraft>(`${examsUrl}/drafts/by-key/${encodeURIComponent(key)}`, {
            signal,
        })
    ).data
}

export async function createExamDraft(fields: ExamDraftFields, key: string): Promise<number> {
    const { data } = await authenticatedApi.post<{ exam_id: number }>(examsUrl, {
        ...toRequest(fields),
        autosave_key: key,
    })
    return data.exam_id
}

export async function updateExamDraft(
    id: number,
    version: number,
    fields: ExamDraftFields,
): Promise<ExamDraft> {
    return (
        await authenticatedApi.put<ExamDraft>(`${examsUrl}/${id}`, { ...toRequest(fields), version })
    ).data
}

export async function deleteExamDraft(id: number): Promise<void> {
    await authenticatedApi.delete(`${examsUrl}/${id}`)
}

export function draftErrorStatus(error: unknown): number | undefined {
    return isAxiosError(error) ? error.response?.status : undefined
}

export function splitSchedule(value: string | null): [date: string, time: string] {
    const [date = '', time = ''] = value?.split('T', 2) ?? []
    const seconds = time.slice(5, 8)
    return [
        date,
        seconds && seconds !== ':00' && /^:\d{2}$/.test(seconds) ? time.slice(0, 8) : time.slice(0, 5),
    ]
}

export function joinSchedule(date: string, time: string): string | null {
    return date || time ? date + 'T' + time : null
}

export function toDraftFields(
    exam: ExamDraftFields & Pick<ExamDraft, 'schedule_inputs'>,
): ExamDraftFields {
    const centerInputTime = (field: ScheduleField) =>
        joinSchedule(...splitSchedule(exam[field] ?? exam.schedule_inputs?.[field] ?? null))
    return {
        kind: exam.kind ?? 'exam',
        homework_week: exam.kind === 'homework' ? exam.homework_week ?? null : null,
        homework_mode: exam.kind === 'homework' ? exam.homework_mode ?? 'next_lesson' : null,
        practice_grade: exam.kind === 'practice' ? exam.practice_grade ?? null : null,
        practice_tags: exam.kind === 'practice' && exam.practice_tags?.length ? exam.practice_tags : null,
        paper_id: exam.paper_id,
        source_file_id: exam.source_file_id ?? null,
        title: exam.title?.trim() || null,
        description: exam.description || null,
        opens_at: centerInputTime('opens_at'),
        closes_at: centerInputTime('closes_at'),
        duration_minutes: exam.duration_minutes,
        show_correct_answers: exam.show_correct_answers ?? false,
        early_entry: exam.early_entry ?? true,
        save_to_bank: exam.save_to_bank ?? true,
        shuffle_questions: exam.shuffle_questions ?? null,
        page_view: exam.page_view ?? false,
        audience: exam.audience?.class_ids.length || exam.audience?.student_ids.length
            ? {
                  class_ids: [...new Set(exam.audience.class_ids)].sort((a, b) => a - b),
                  student_ids: [...new Set(exam.audience.student_ids)].sort((a, b) => a - b),
              }
            : null,
    }
}

function toRequest(input: ExamDraftFields) {
    const fields = toDraftFields(input)
    const schedule_inputs: Partial<Record<ScheduleField, string>> = {}
    const timestamps = { opens_at: fields.opens_at, closes_at: fields.closes_at }
    for (const field of ['opens_at', 'closes_at'] as const) {
        const value = timestamps[field]
        if (value && splitSchedule(value).some((part) => !part)) {
            schedule_inputs[field] = value
            timestamps[field] = null
        }
    }
    return {
        ...fields,
        ...timestamps,
        schedule_inputs: Object.keys(schedule_inputs).length ? schedule_inputs : null,
    }
}

type ErrorDetail = string | { msg?: string }[] | { code?: string; message?: string; problems?: string[] }

function errorDetail(error: unknown): ErrorDetail | undefined {
    return isAxiosError<{ detail?: ErrorDetail }>(error) ? error.response?.data?.detail : undefined
}

export function draftValidationMessage(error: unknown): string {
    const detail = errorDetail(error)
    if (typeof detail === 'string') return detail
    if (Array.isArray(detail)) return detail[0]?.msg?.replace(/^Value error, /, '') || 'Kiểm tra lại thông tin kỳ thi.'
    return detail?.message || 'Kiểm tra lại thông tin kỳ thi.'
}

// Mã lỗi backend gửi khi đề đã chọn không còn dùng được (PaperUnavailableError). Bản backend cũ chỉ gửi chuỗi,
// khi đó giao diện vẫn hiện đúng thông điệp nhưng không biết chắc lỗi nằm ở ô "Đề thi".
export function isPaperUnavailable(error: unknown): boolean {
    const detail = errorDetail(error)
    return draftErrorStatus(error) === 422 && typeof detail === 'object' && !Array.isArray(detail)
        && detail?.code === 'PAPER_UNAVAILABLE'
}

export type PublishExamResult = { exam_id: number; participants: number; skipped_student_ids: number[] }

export type PublishLabels = { bank_grade: number; bank_category: string }

export async function publishExam(id: number, version: number, labels?: PublishLabels): Promise<PublishExamResult> {
    return (await authenticatedApi.post<PublishExamResult>(`${examsUrl}/${id}/publish`, { version, ...labels }, { timeout: 35000 })).data
}

// 422 khi phát hành trả danh sách điều còn thiếu để cô sửa một lượt.
export function publishProblems(error: unknown): string[] {
    const detail = errorDetail(error)
    if (detail && typeof detail === 'object' && !Array.isArray(detail) && detail.problems?.length) return detail.problems
    return [draftValidationMessage(error)]
}

// Lời nhắn khi bấm phát hành không thành công, theo mã lỗi của API.
export function publishFailureProblems(error: unknown): string[] {
    const code = draftErrorStatus(error)
    if (code === 422) return publishProblems(error)
    if (code === 503) return ['Máy chủ đang bận xử lý đề. Hãy thử phát hành lại sau.']
    if (code === 409) return ['Kỳ thi vừa được cập nhật ở nơi khác. Hãy tải lại trang rồi phát hành.']
    if (code === 404 || code === 410) return ['Kỳ thi nháp này không còn trong danh sách.']
    if (code === 401 || code === 403) return ['Phiên đăng nhập đã kết thúc. Hãy đăng nhập lại.']
    return ['Chưa phát hành được kỳ thi. Hãy thử lại.']
}

// Kiểm tra trước ở trình duyệt các điều kiện phát hành không cần dữ liệu máy chủ, cùng thứ tự với backend.
// Đề có đủ đáp án và lớp có học sinh hay không vẫn do API kiểm tra khi phát hành.
export function examPublishProblems(
    fields: ExamDraftFields,
    { missingAnswers = 0, withoutLesson = false, now = new Date() }: { missingAnswers?: number; withoutLesson?: boolean; now?: Date } = {},
) {
    const schedule: string[] = []
    const [openDate, openTime] = splitSchedule(fields.opens_at)
    const [closeDate, closeTime] = splitSchedule(fields.closes_at)
    const windowMinutes = openDate && openTime && closeDate && closeTime && fields.opens_at && fields.closes_at
        ? minutesBetweenCenterTimes(fields.opens_at, fields.closes_at)
        : NaN
    if (!openDate) schedule.push('Chưa chọn ngày mở phòng.')
    if (!openTime) schedule.push('Chưa chọn giờ mở phòng.')
    if (!closeDate) schedule.push('Chưa chọn ngày đóng phòng.')
    if (!closeTime) schedule.push('Chưa chọn giờ đóng phòng.')
    if (!Number.isFinite(windowMinutes)) {
        if (!schedule.length) schedule.push('Ngày giờ mở hoặc đóng phòng chưa hợp lệ.')
    } else if (windowMinutes <= 0) schedule.push('Giờ đóng phòng phải sau giờ mở phòng.')
    else if (fields.closes_at && minutesBetweenCenterTimes(formatCenterDateTime(now), fields.closes_at) <= 0)
        schedule.push('Giờ đóng phòng đã qua.')
    if (fields.kind !== 'exam') schedule.length = 0
    if (fields.kind === 'homework') {
        if (fields.homework_week === null ? !withoutLesson : !Number.isInteger(fields.homework_week) || fields.homework_week < 1)
            schedule.push('Nhập buổi học của bài tập, hoặc chọn Không theo buổi.')
        if (fields.homework_mode === 'fixed') {
            if (!fields.closes_at || !closeDate || !closeTime) schedule.push('Chọn ngày và giờ hết hạn nộp.')
            else if (!(minutesBetweenCenterTimes(formatCenterDateTime(now), fields.closes_at) > 0))
                schedule.push('Hạn nộp phải sau thời điểm giao bài.')
        }
    }
    if (fields.kind === 'practice') {
        if (!fields.practice_grade) schedule.push('Chọn khối của đề luyện tập.')
        if (!fields.practice_tags?.length) schedule.push('Chọn ít nhất một thẻ phân loại đề.')
    }
    if (fields.duration_minutes === null) schedule.push('Chưa nhập thời lượng làm bài.')
    else if (!Number.isInteger(fields.duration_minutes) || fields.duration_minutes < 1)
        schedule.push('Thời lượng làm bài phải là số nguyên dương.')
    else if (fields.kind === 'exam' && windowMinutes > 0 && windowMinutes < fields.duration_minutes)
        schedule.push('Thời lượng làm bài dài hơn khung mở phòng.')
    const paper: string[] = []
    if (!fields.paper_id) {
        paper.push(fields.source_file_id ? 'Chưa duyệt xong đáp án đề thi.' : 'Chưa chọn đề thi.')
    } else if (missingAnswers > 0) {
        paper.push(`Chưa duyệt xong đáp án đề thi. Còn ${missingAnswers} câu chưa có đáp án.`)
    }
    return {
        title: fields.title?.trim() ? [] : ['Chưa nhập tên kỳ thi.'],
        schedule,
        paper,
        audience: fields.audience?.class_ids.length || fields.audience?.student_ids.length
            ? [] : ['Chưa chọn lớp hoặc học sinh dự thi.'],
    }
}
