import type { DocxReviewBlock, PdfQuestionKind, UploadedExamSource } from '../../../teacher/exams/imports/services/sourceFileService'
import { isAxiosError } from 'axios'
import { authenticatedApi } from '../../../auth/session/authenticatedApi'
import type { ExamAnswer, ExamAnswers } from '../../../../components/exams/examPaperTypes'
import type {
    BankQuestion, BankResult, QuestionSummary, PracticeAttemptState, PracticeHistoryItem, PracticeSaveResult, StudentPracticePapers,
} from '../types/studentPracticeTypes'

const practice = '/student/practice'

/**
 * server_now là giờ máy chủ lúc xử lý; tới máy em thì đã trôi thêm khoảng nửa thời gian khứ hồi.
 * Cộng phần đó để đồng hồ không chạy chậm hơn hạn thật ở máy chủ.
 */
async function withServerNowAtArrival(request: () => Promise<{ data: PracticeAttemptState }>) {
    const sent = performance.now()
    const { data } = await request()
    const serverNow = Date.parse(data.server_now)
    if (!Number.isFinite(serverNow)) return data
    return { ...data, server_now: new Date(serverNow + (performance.now() - sent) / 2).toISOString() }
}

export async function getPracticeHistory(signal: AbortSignal) {
    const { data } = await authenticatedApi.get<PracticeHistoryItem[]>(`${practice}/history`, { signal })
    return data
}

export async function getStudentPracticePapers(signal: AbortSignal) {
    const { data } = await authenticatedApi.get<StudentPracticePapers>(`${practice}/papers`, { signal })
    return data
}

/** Trả lượt đang làm của đề nếu có, không thì mở lượt mới. */
export async function startStudentPractice(paperId: number, duration?: number) {
    return withServerNowAtArrival(() => authenticatedApi.post<PracticeAttemptState>(`${practice}/papers/${paperId}/attempts`, null, { params: { duration } }))
}

export async function getStudentPracticeAttempt(attemptId: number, signal?: AbortSignal) {
    return withServerNowAtArrival(() => authenticatedApi.get<PracticeAttemptState>(`${practice}/attempts/${attemptId}`, { signal }))
}

export async function saveStudentPracticeAnswers(attemptId: number, answers: ExamAnswers, version: number) {
    const { data } = await authenticatedApi.put<PracticeSaveResult>(`${practice}/attempts/${attemptId}/answers`, { answers, version })
    return data
}

/** Không gửi answers thì máy chủ chấm bản đã lưu. */
export async function submitStudentPractice(attemptId: number, body: { answers?: ExamAnswers; version?: number }) {
    return withServerNowAtArrival(() => authenticatedApi.post<PracticeAttemptState>(`${practice}/attempts/${attemptId}/submit`, body))
}

export async function loadStudentPracticePdf(attemptId: number, signal: AbortSignal): Promise<Blob> {
    const { data } = await authenticatedApi.get<Blob>(`${practice}/attempts/${attemptId}/paper-file`, { responseType: 'blob', signal })
    if (data.size === 0 || data.type.split(';')[0] !== 'application/pdf') throw new Error('Máy chủ chưa trả tệp PDF hợp lệ.')
    return data
}

export async function loadStudentPracticeImage(attemptId: number, reference: string, signal: AbortSignal): Promise<Blob> {
    const { data } = await authenticatedApi.get<Blob>(`${practice}/attempts/${attemptId}/paper-image`, {
        params: { reference }, responseType: 'blob', signal, timeout: 180_000,
    })
    return data
}

type PracticeErrorDetail = { code?: string; message?: string; status?: string; server_answers?: ExamAnswers; server_version?: number }

/** Mã HTTP và `detail` ({code, message, ...}) của lỗi Tự luyện; mất mạng thì status = undefined. */
export function practiceError(error: unknown): { status?: number; detail: PracticeErrorDetail } {
    if (!isAxiosError(error)) return { detail: {} }
    const detail: unknown = error.response?.data?.detail
    return {
        status: error.response?.status,
        detail: detail && typeof detail === 'object' ? detail as PracticeErrorDetail : { message: typeof detail === 'string' ? detail : undefined },
    }
}

export async function removePracticePaper(paperId: number) {
    await authenticatedApi.delete(`${practice}/papers/${paperId}`)
}

export async function getPracticeQuestions(signal: AbortSignal) {
    return (await authenticatedApi.get<BankQuestion[]>(`${practice}/questions`, { signal })).data
}

export async function getQuestionSummary(signal: AbortSignal) {
    return (await authenticatedApi.get<QuestionSummary[]>(`${practice}/question-summary`, { signal })).data
}

export async function questionAction(item: BankQuestion, clientKey: string, body:
    | { action: 'tag'; chapter: string; topic: string }
    | { action: 'remove' }
    | { action: 'answer' | 'key'; answer: ExamAnswer }
) {
    const path = `${practice}/questions/${item.paper_id}/${encodeURIComponent(item.question.id)}`
    return (await authenticatedApi.post<BankResult>(path, { ...body, client_key: clientKey })).data
}

export async function addPracticeQuestion(form: FormData, clientKey: string) {
    const text = (name: string) => String(form.get(name) ?? '').trim()
    const block = (value: string) => ({ kind: 'text', text: value, ref: '', latex: '', needs_conversion: false })
    const title = text('question')
    const type = text('kind')
    const labels = type === 'multiple_choice' ? ['A', 'B', 'C', 'D'] : type === 'true_false' ? ['a', 'b', 'c', 'd'] : []
    const options = Object.fromEntries(labels.map(label => [label, [block(text(label))]]))
    const answer = type === 'true_false'
        ? Object.fromEntries(labels.map(label => [label, text('key-' + label) === 'true']))
        : text('answer') || null
    const question = { number: 1, type, answer, content: { stem: [block(title)], options } }
    await authenticatedApi.post(`${practice}/questions`, {
        title: title.slice(0, 240), client_key: clientKey, sections: [{ questions: [question] }],
        grade: Number(text('grade')) || null, chapter: text('chapter'), topic: text('topic'),
    })
}

export async function loadQuestionMedia(paperId: number, signal: AbortSignal, reference?: string) {
    const path = `${practice}/questions/${paperId}/${reference ? 'image' : 'file'}`
    return (await authenticatedApi.get<Blob>(path, { signal, responseType: 'blob', params: { reference } })).data
}

export type PreviewSection = {
  exam: number
  questions: {
    number: number
    type: PdfQuestionKind
    has_answer: boolean
    excerpt?: string
    content?: { stem: DocxReviewBlock[]; options: Record<string, DocxReviewBlock[]> }
  }[]
}

function sourceUrl(source: UploadedExamSource) {
  return `${practice}/imports/source-files/${source.source_file_id}`
}

export async function previewPractice(source: UploadedExamSource, signal: AbortSignal) {
  const path = source.kind === 'docx' ? 'docx-review' : 'review'
  const response = await authenticatedApi.get<{ sections: PreviewSection[] }>(`${sourceUrl(source)}/${path}`, { signal, timeout: 30000 })
  return response.data.sections
}

export async function savePracticePreview(source: UploadedExamSource, exam: number, title: string, key: string) {
  await authenticatedApi.post(`${sourceUrl(source)}/save`, null, {
    params: { exam, title, kind: source.kind, client_key: key }, timeout: 35000,
  })
}
