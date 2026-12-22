import { api } from '../../../../../lib/axios'
import { prioritizeRequest } from '../../../../../lib/liveConnection'
import type { IntegrityCounters } from '../integrity/integrityTracker'
import { authenticatedApi } from '../../../../auth/session/authenticatedApi'
import { getAccessToken, subscribeAccessToken } from '../../../../auth/session/accessToken'
import { CanceledError } from 'axios'
import type { ExamScore } from '../../../../../components/exams/examPaperTypes'
import { readStudentLive, sameSession } from '../../../studentLiveReads'
import type { AttemptControl, AttemptState, AttemptTiming, LobbyState, StartedExam, StudentAnswers, StudentExam, StudentExamReviewData } from '../types/studentExamRoomTypes'

const studentExams = '/student/exams'
// A cold PDF download can exceed the normal 15 s API timeout during simultaneous starts.
const pdfTimeoutMs = 60_000
const deviceStorageKey = 'lms-exam-device-id'
let temporaryDeviceId: string | undefined

export class ExamIdUnavailable extends Error {
    constructor() {
        super('Trình duyệt không tạo được mã cho lượt thi. Hãy báo giám thị và giữ thẻ này mở.')
    }
}

// Both API fields accept opaque strings of 8–64 characters.
export function createExamClientId(): string {
    const source = globalThis.crypto
    try {
        if (typeof source?.randomUUID === 'function') return source.randomUUID()
        const bytes = source.getRandomValues(new Uint8Array(16))
        return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
    } catch {
        throw new ExamIdUnavailable()
    }
}

function getDeviceId(): string {
    try {
        const saved = localStorage.getItem(deviceStorageKey)
        if (saved && saved.length >= 8 && saved.length <= 64) return saved
    } catch {
        // Storage can be blocked even when Web Crypto is available.
    }
    temporaryDeviceId ??= createExamClientId()
    try {
        localStorage.setItem(deviceStorageKey, temporaryDeviceId)
    } catch {
        // Keep the same device ID in memory for this page.
    }
    return temporaryDeviceId
}

export async function listStudentExams(signal: AbortSignal): Promise<StudentExam[]> {
    return readStudentLive('exams', () => authenticatedApi.get<StudentExam[]>(studentExams, { signal }).then(({ data }) => data), signal)
}

export async function loadStudentExamReview(examId: number, attemptId: number, includeAnswers: boolean, signal: AbortSignal) {
    return (await authenticatedApi.get<StudentExamReviewData>(`${studentExams}/${examId}/review`, {
        params: { attempt_id: attemptId, include_answers: includeAnswers }, signal,
    })).data
}

const inlineLimit = 64 * 1024
let lastPdf: { attemptId: number; token: string; file: Blob; digest: Promise<string | null>; unsubscribe: () => void } | undefined

function forgetPdf() {
    lastPdf?.unsubscribe()
    lastPdf = undefined
}

// Keep at most the last large exam in this tab. A digest is never an access credential.
function rememberPdf(attemptId: number, file: Blob, token: string | null) {
    if (!token || getAccessToken() !== token || file.size <= inlineLimit || file.size > 16 * 1024 * 1024
        || !globalThis.crypto?.subtle) return
    forgetPdf()
    const digest = file.arrayBuffer().then(bytes => crypto.subtle.digest('SHA-256', bytes))
        .then(hash => Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join(''))
        .catch(() => null)
    const unsubscribe = subscribeAccessToken(() => {
        if (getAccessToken() !== token) forgetPdf()
    })
    lastPdf = { attemptId, token, file, digest, unsubscribe }
}

export async function loadStudentReviewPdf(examId: number, attemptId: number, signal: AbortSignal, size?: number): Promise<Blob> {
    const token = getAccessToken()
    const load = () => authenticatedApi.get<Blob>(`${studentExams}/${examId}/review/paper-file`, {
        params: { attempt_id: attemptId }, responseType: 'blob', signal, timeout: pdfTimeoutMs,
    }).then(({ data }) => data)
    const options = { review_exam_id: examId, review_attempt_id: attemptId }
    const cached = lastPdf
    const large = size !== undefined && size > inlineLimit
    if (large && cached?.attemptId === attemptId && cached.token === token && cached.file.size === size) {
        const [current, digest] = await Promise.all([
            readStudentLive<string | null>('review_pdf_sha256', async () => null, signal, options),
            cached.digest,
        ])
        if (signal.aborted || !sameSession(token)) throw new CanceledError()
        if (current && current === digest && cached === lastPdf) return cached.file
    }
    // Cold large files start immediately, in parallel with the live JSON request.
    const data = large ? await load() : await readStudentLive<Blob | string>('review_pdf', load, signal, options)
    if (signal.aborted || !sameSession(token)) throw new CanceledError()
    if (typeof data === 'string') {
        const bytes = Uint8Array.from(atob(data), char => char.charCodeAt(0))
        return requirePdf(new Blob([bytes], { type: 'application/pdf' }))
    }
    const file = requirePdf(data)
    rememberPdf(attemptId, file, token)
    return file
}

export async function loadStudentReviewImage(examId: number, attemptId: number, reference: string, signal: AbortSignal): Promise<Blob> {
    return (await authenticatedApi.get<Blob>(`${studentExams}/${examId}/review/paper-image`, {
        params: { attempt_id: attemptId, reference }, responseType: 'blob', signal, timeout: 180_000,
    })).data
}

export async function startStudentExam(examId: number, signal: AbortSignal): Promise<StartedExam> {
    const token = getAccessToken()
    const entry = lobbyPdf?.examId === examId && lobbyPdf.token === token ? lobbyPdf : undefined
    const { data } = await prioritizeRequest(authenticatedApi.post<StartedExam & { lobby_pdf_key?: string }>(
        `${studentExams}/${examId}/start`, { device_id: getDeviceId(), has_lobby_pdf: !!entry?.bytes }, { signal },
    ))
    if (signal.aborted || !sameSession(token)) throw new CanceledError()
    // Keep the key out of React state and the draft in sessionStorage.
    const { lobby_pdf_key: key, ...attempt } = data
    if (entry && lobbyPdf === entry) {
        if (key && entry.bytes) entry.release = { attemptId: attempt.attempt_id, key }
        else entry.clear()
    }
    return attempt
}

let lobbyPdf: {
    examId: number
    token: string
    bytes?: ArrayBuffer
    release?: { attemptId: number; key: string }
    clear: () => void
} | undefined

export function preloadLobbyPdf(examId: number, onReady?: () => void) {
    const token = getAccessToken()
    if (!token || !globalThis.crypto?.subtle || typeof DecompressionStream === 'undefined'
        || typeof navigator === 'undefined'
        || (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) return
    if (lobbyPdf?.examId === examId && lobbyPdf.token === token) return
    lobbyPdf?.clear()
    const controller = new AbortController()
    const unsubscribe = subscribeAccessToken(() => {
        if (getAccessToken() !== token) clear()
    })
    const timer = window.setTimeout(clear, 12 * 60_000)
    function clear() {
        controller.abort()
        unsubscribe()
        window.clearTimeout(timer)
        if (lobbyPdf?.clear === clear) lobbyPdf = undefined
    }
    lobbyPdf = { examId, token, clear }
    void authenticatedApi.get<ArrayBuffer>(`${studentExams}/${examId}/lobby/pdf`, {
        responseType: 'arraybuffer', signal: controller.signal, timeout: pdfTimeoutMs,
    }).then(({ data }) => {
        if (lobbyPdf?.clear !== clear || !data || data.byteLength <= 28) return clear()
        lobbyPdf.bytes = data
        onReady?.()
    }).catch(clear)
}

async function openLobbyPdf(bytes: ArrayBuffer, encodedKey: string) {
    const raw = Uint8Array.from(atob(encodedKey), char => char.charCodeAt(0))
    const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt'])
    const compressed = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: bytes.slice(0, 12) }, key, bytes.slice(12),
    )
    const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'))
    const pdf = await new Response(stream).blob()
    return requirePdf(pdf.slice(0, pdf.size, 'application/pdf'))
}

export async function loadStudentExamPdf(attemptId: number, attemptToken: string, signal: AbortSignal, examId?: number): Promise<Blob> {
    const token = getAccessToken()
    const entry = lobbyPdf
    if (entry?.bytes && entry.examId === examId && entry.token === token && entry.release?.attemptId === attemptId) {
        const file = await openLobbyPdf(entry.bytes, entry.release.key).catch(() => undefined)
        if (signal.aborted || !sameSession(token)) throw new CanceledError()
        entry.clear()
        if (file) {
            rememberPdf(attemptId, file, token)
            return file
        }
    }
    // Đường tải đề cần token lượt thi. Client xác thực chung sẽ gắn token đăng nhập thay thế.
    const { data } = await api.get<Blob>(`${studentExams}/attempts/${attemptId}/paper-file`, {
        headers: { Authorization: `Bearer ${attemptToken}` },
        responseType: 'blob',
        timeout: pdfTimeoutMs,
        signal,
    })
    if (signal.aborted || !sameSession(token)) throw new CanceledError()
    const file = requirePdf(data)
    rememberPdf(attemptId, file, token)
    return file
}

function requirePdf(data: Blob) {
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
        timeout: 180_000,
    })
    return data
}

export async function loadLobby(examId: number, signal: AbortSignal) {
    return (await authenticatedApi.get<LobbyState>(`${studentExams}/${examId}/lobby`, { signal, timeout: 4000 })).data
}

export async function watchLobby(examId: number, signal: AbortSignal, receive: (state: LobbyState) => void) {
    const { data } = await authenticatedApi.get<ReadableStream<Uint8Array>>(`${studentExams}/${examId}/lobby`, {
        params: { stream: true }, signal, timeout: 80_000, adapter: 'fetch', responseType: 'stream',
    })
    await readEvents(data, signal, receive)
}

export async function watchAttemptTiming(attemptId: number, token: string, signal: AbortSignal,
    receive: (value: AttemptTiming | AttemptControl) => void, heartbeat: () => void) {
    const { data } = await api.get<ReadableStream<Uint8Array>>(`${studentExams}/attempts/${attemptId}/timing/stream`, {
        headers: { Authorization: `Bearer ${token}` }, signal, timeout: 150_000, adapter: 'fetch', responseType: 'stream',
    })
    await readEvents(data, signal, receive, heartbeat)
}

async function readEvents<T>(data: ReadableStream<Uint8Array>, signal: AbortSignal,
    receive: (value: T) => void, heartbeat?: () => void) {
    const reader = data.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    try {
        while (!signal.aborted) {
            const { value, done } = await reader.read()
            if (done || signal.aborted) break
            buffer += decoder.decode(value, { stream: true })
            const frames = buffer.split(/\r?\n\r?\n/)
            buffer = frames.pop() ?? ''
            for (const frame of frames) {
                if (frame.startsWith('data: ')) receive(JSON.parse(frame.slice(6)))
                heartbeat?.()
            }
        }
    } finally {
        await reader.cancel()
    }
}

export async function loadStudentAttemptTiming(attemptId: number, token: string, signal: AbortSignal) {
    return (await api.get<AttemptTiming | AttemptControl>(`${studentExams}/attempts/${attemptId}/timing`, {
        params: { include_control: true },
        headers: { Authorization: `Bearer ${token}` }, signal, timeout: 4_000,
    })).data
}

export async function saveStudentAnswers(
    attemptId: number, token: string, epoch: number, version: number, answers: StudentAnswers,
    progress: IntegrityCounters, leaving = false, previous?: StudentAnswers,
) {
    const body = { epoch, base_version: version, answers, progress, previous_answers: previous }
    // Leave room in the browser's shared keepalive budget for integrity events.
    const keepalive = leaving && typeof fetch === 'function' && new Blob([JSON.stringify(body)]).size <= 60 * 1024
    return (await api.put<AttemptTiming & { answers_version: number }>(
        `${studentExams}/attempts/${attemptId}/answers`,
        body,
        {
            headers: { Authorization: `Bearer ${token}` },
            ...(keepalive ? { adapter: 'fetch', fetchOptions: { keepalive: true } } : {}),
        },
    )).data
}

export async function submitStudentAnswers(attemptId: number, token: string, epoch: number, requestId: string, answers: StudentAnswers) {
    return (await api.post<ExamScore & { receipt_code: string; late: boolean }>(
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
