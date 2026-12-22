import { CanceledError, isAxiosError } from 'axios'
import { getAccessToken, tokenUserId } from '../auth/session/accessToken'
import { authenticatedApi } from '../auth/session/authenticatedApi'

type Part = 'exams' | 'leaderboard' | 'statistics' | 'papers' | 'practice_attempt' | 'history'
    | 'materials' | 'notifications' | 'review_pdf' | 'review_pdf_sha256'
type Options = {
    class_id?: string; exam_id?: string; limit?: number; attempt_id?: number
    review_exam_id?: number; review_attempt_id?: number
}
type ReadRequest = {
    part: Part
    options: Options
    signal?: AbortSignal
    fallback: () => Promise<unknown>
    resolve: (value: unknown) => void
    reject: (reason: unknown) => void
}

const pending = new Map<string | null, ReadRequest[]>()

export function sameSession(token: string | null) {
    const current = getAccessToken()
    const user = tokenUserId(token)
    return token === current || (user !== null && tokenUserId(current) === user)
}

async function flush(token: string | null, queued: ReadRequest[]) {
    pending.delete(token)
    const requests = queued.filter(request => !request.signal?.aborted)
    if (!requests.length) return

    async function finish(request: ReadRequest, snapshot: Partial<Record<Part, unknown>>) {
        if (request.signal?.aborted) return
        try {
            if (!sameSession(token)) throw new CanceledError('Phiên đăng nhập đã thay đổi.')
            const data = snapshot[request.part] ?? await request.fallback()
            if (!sameSession(token)) throw new CanceledError('Phiên đăng nhập đã thay đổi.')
            request.resolve(data)
        } catch (error) {
            request.reject(error)
        }
    }

    try {
        if (!sameSession(token)) throw new CanceledError('Phiên đăng nhập đã thay đổi.')
        const unique = new Map(requests.map(request => [request.part, JSON.stringify(request.options)]))
        const canBatch = (unique.size > 1 || unique.has('review_pdf_sha256') || (requests.length > 1 && unique.has('materials')))
            && requests.every(request => unique.get(request.part) === JSON.stringify(request.options))
        let snapshot: Partial<Record<Part, unknown>> = {}
        if (canBatch) {
            const params = new URLSearchParams()
            for (const part of unique.keys()) params.append('part', part)
            for (const { options } of requests) {
                for (const [key, value] of Object.entries(options)) {
                    if (value !== undefined) params.set(key, String(value))
                }
            }
            try {
                snapshot = (await authenticatedApi.get<typeof snapshot>('/student/live-reads', { params })).data
            } catch (error) {
                // Old API versions and per-part errors are handled by the original requests.
                if (!isAxiosError(error) || (error.response?.status !== 404 && error.response?.status !== 422)) throw error
            }
        }
        await Promise.all(requests.map(request => finish(request, snapshot)))
    } catch (error) {
        for (const request of requests) request.reject(error)
    }
}

export function readStudentLive<T>(
    part: Part,
    fallback: () => Promise<T>,
    signal?: AbortSignal,
    options: Options = {},
): Promise<T> {
    if (signal?.aborted) return Promise.reject(new CanceledError())
    if (typeof window === 'undefined') return fallback()
    const token = getAccessToken()
    return new Promise<T>((resolve, reject) => {
        const abort = () => reject(new CanceledError())
        signal?.addEventListener('abort', abort, { once: true })
        const request: ReadRequest = {
            part, options, signal, fallback,
            resolve: value => {
                signal?.removeEventListener('abort', abort)
                if (!signal?.aborted) resolve(value as T)
            },
            reject: error => {
                signal?.removeEventListener('abort', abort)
                reject(error)
            },
        }
        const queued = pending.get(token)
        if (queued) queued.push(request)
        else {
            pending.set(token, [request])
            window.setTimeout(() => {
                const batch = pending.get(token)
                if (batch) void flush(token, batch)
            }, 40)
        }
    })
}
