import type { KnowledgeFolder } from '../types/studentPracticeTypes'
import type { DocxReviewBlock, PdfQuestionKind, UploadedExamSource } from '../../../teacher/exams/imports/services/sourceFileService'
import { isAxiosError } from 'axios'
import { authenticatedApi } from '../../../auth/session/authenticatedApi'
import { readStudentLive } from '../../studentLiveReads'
import type { ExamAnswer, ExamAnswers } from '../../../../components/exams/examPaperTypes'
import type {
    BankQuestion, BankResult, PendingRandom, RandomProgress, RandomReview, QuestionSummary, PracticeAttemptState, PracticeHistoryItem, PracticeSaveResult, StudentPracticePapers,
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

export async function getPracticeHistory(signal: AbortSignal, days = 30) {
    if (days > 30) return (await authenticatedApi.get<PracticeHistoryItem[]>(
        `${practice}/history/extended`, { signal, params: { days } },
    )).data
    return readStudentLive('history', () => authenticatedApi.get<PracticeHistoryItem[]>(
        `${practice}/history`, { signal },
    ).then(({ data }) => data), signal)
}

export async function getStudentPracticePapers(signal: AbortSignal) {
    return readStudentLive('papers', () => authenticatedApi.get<StudentPracticePapers>(
        `${practice}/papers`, { signal },
    ).then(({ data }) => data), signal)
}

/** Trả lượt đang làm của đề nếu có, không thì mở lượt mới. */
export async function startStudentPractice(paperId: number, duration?: number) {
    return withServerNowAtArrival(() => authenticatedApi.post<PracticeAttemptState>(`${practice}/papers/${paperId}/attempts`, null, { params: { duration } }))
}

export async function getStudentPracticeAttempt(attemptId: number, signal?: AbortSignal) {
    return withServerNowAtArrival(async () => ({
        data: await readStudentLive('practice_attempt', () => authenticatedApi.get<PracticeAttemptState>(
            `${practice}/attempts/${attemptId}`, { signal },
        ).then(({ data }) => data), signal, { attempt_id: attemptId }),
    }))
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

export async function getPracticeCategories(signal: AbortSignal) {
    return (await authenticatedApi.get<string[]>(`${practice}/categories`, { signal })).data
}

/** Lát 3.4: em sửa Khối và Loại đề của đề mình đã lưu. */
export async function editPracticeLabels(paperId: number, previous: PracticeLabels | null, labels: PracticeLabels | null) {
    const clean = (value: PracticeLabels | null) => value && (value.grade || value.category)
        ? { grade: value.grade || null, category: value.category || null } : null
    await authenticatedApi.put(`${practice}/papers/${paperId}/labels`, { previous: clean(previous), labels: clean(labels) })
}

/** Em sửa đáp án một câu của đề mình tải lên; máy chủ chấm lại các lượt đã nộp. previous là đáp án em đang thấy. */
export async function editAnswerKey(paperId: number, questionId: string, previous: ExamAnswer | string[] | null, answer: ExamAnswer) {
    await authenticatedApi.put(`${practice}/papers/${paperId}/answer-key/${encodeURIComponent(questionId)}`, { previous, answer })
}

export async function getPracticeQuestions(signal: AbortSignal) {
    return (await authenticatedApi.get<{ nodes: KnowledgeFolder[]; questions: BankQuestion[] }>(`${practice}/question-bank`, { signal })).data
}

export async function getQuestionSummary(signal: AbortSignal, days = 30) {
    return (await authenticatedApi.get<QuestionSummary[]>(`${practice}/question-summary`, { signal, params: { days } })).data
}

export async function getPendingRandom(signal: AbortSignal) {
    return (await authenticatedApi.get<PendingRandom | null>(`${practice}/random/current`, { signal })).data
}

export async function saveCollection(id: string, title: string, questions: [number, string][]) {
    await authenticatedApi.post(practice + '/collections', { id, title, questions })
}

/** Lát 3.5: sửa đề ghép thành đề mới, gỡ bản cũ; các lần đã luyện giữ trong lịch sử. */
export async function replaceCollection(previousId: string, id: string, title: string, questions: [number, string][]) {
    await authenticatedApi.put(practice + '/collections/' + previousId, { replacement: { id, title, questions } })
}

export async function removeCollection(id: string) {
    await authenticatedApi.delete(practice + '/collections/' + id)
}

export async function startRandom(body: {
    collection_id?: string
    key: string; replace_key?: string; questions: [number, string][]; topic: string; difficulty: string | null
}) {
    return (await authenticatedApi.post<PendingRandom>(`${practice}/random/current`, body)).data
}

export async function getRandomReview(id: number, signal: AbortSignal) {
    return (await authenticatedApi.get<RandomReview[]>(`${practice}/history/random/${id}`, { signal })).data
}

export async function questionAction(item: BankQuestion, clientKey: string, body:
    | { action: 'tag'; chapter: string; topic: string }
    | { action: 'remove' }
    | { action: 'answer' | 'key'; answer: ExamAnswer },
    randomSet?: RandomProgress,
) {
    const path = `${practice}/questions/${item.paper_id}/${encodeURIComponent(item.question.id)}`
    return (await authenticatedApi.post<BankResult>(path, { ...body, client_key: clientKey, random_set: randomSet })).data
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

export async function getWordPrompt() {
  return (await authenticatedApi.get<{ prompt: string }>(`${practice}/imports/word-prompt`)).data.prompt
}

export type PracticeLabels = { grade: number | null; category: string | null }
export type PreviewSection = {
  paper_labels?: PracticeLabels
  exam: number
  questions: {
    number: number
    type: PdfQuestionKind
    has_answer: boolean
    classification?: { labels: string[]; issues: string[] }
    excerpt?: string
    content?: { stem: DocxReviewBlock[]; options: Record<string, DocxReviewBlock[]> }
  }[]
}

function sourceUrl(source: UploadedExamSource) {
  return `${practice}/imports/source-files/${source.source_file_id}`
}

export async function previewPractice(source: UploadedExamSource, signal: AbortSignal) {
  const path = source.kind === 'docx' ? 'docx-review' : 'review'
  const response = await authenticatedApi.get<{ sections: PreviewSection[]; categories: string[] }>(`${sourceUrl(source)}/${path}`, { signal, timeout: 30000 })
  return response.data
}

/** Chữ em sửa theo mã câu "<phần>.<câu>" rồi theo "stem" hoặc nhãn phương án. Không có đáp án. */
export type PracticeTextEdits = Record<string, Record<string, string>>

export async function savePracticePreview(source: UploadedExamSource, exam: number, title: string, key: string, labels: PracticeLabels,
  edits: PracticeTextEdits = {}) {
  await authenticatedApi.post(`${sourceUrl(source)}/save`, Object.keys(edits).length ? { edits } : null, {
    params: { ...labels, exam, title, kind: source.kind, client_key: key }, timeout: 35000,
  })
}
