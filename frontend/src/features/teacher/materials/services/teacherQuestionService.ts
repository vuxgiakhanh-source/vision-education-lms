import { authenticatedApi } from '../../../auth/session/authenticatedApi'

export type Question = { id: string; grade: string; topic: string; level: string; content: string; answer: string; version: number }

export async function getQuestions(signal: AbortSignal) {
    return (await authenticatedApi.get<Question[]>('/teacher/questions', { signal })).data
}

export async function saveQuestion({ id, ...body }: Question) {
    return (await authenticatedApi.put<Question>('/teacher/questions/' + id, body)).data
}
