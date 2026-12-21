import { authenticatedApi } from '../../../auth/session/authenticatedApi'

export type Question = { id: string; grade: string; topic: string; level: string; content: string; answer: string; version: number; options?: Record<string, string> | null }

export async function getQuestions(signal: AbortSignal) {
    return (await authenticatedApi.get<Question[]>('/teacher/questions', { signal })).data
}

export async function saveQuestion({ id, ...body }: Question) {
    return (await authenticatedApi.put<Question>('/teacher/questions/' + id, body)).data
}

export async function createPaperFromQuestions(title: string, client_key: string, questions: Pick<Question, 'id' | 'version'>[], folder_version?: number) {
    return (await authenticatedApi.post<{ paper_id: number; missing: string[] }>('/teacher/questions/papers', {
        title, client_key, questions, folder_version,
    })).data
}

export async function deleteBankQuestion(question: Pick<Question, 'id' | 'version'>) {
    await authenticatedApi.delete('/teacher/questions/' + question.id, { params: { version: question.version } })
}
