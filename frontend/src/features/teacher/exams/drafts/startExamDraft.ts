import { emptyExamDraft } from './services/draftService'
import { writePendingDraft } from './pendingDrafts'

export function startExamDraft(teacherId: number, paperId: number | null = null) {
    if (paperId === null) return '/teacher-exams/new'
    const key = crypto.randomUUID()
    const fields = { ...emptyExamDraft, paper_id: paperId }
    writePendingDraft(teacherId, { key, examId: null, version: null, fields, base: fields })
    return `/teacher-exams/new?draft=${key}&start=1`
}
