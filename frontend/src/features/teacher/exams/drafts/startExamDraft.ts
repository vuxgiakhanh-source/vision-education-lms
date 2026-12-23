import { randomUuid } from '../../../../lib/randomUuid'
import { emptyExamDraft } from './services/draftService'
import { writePendingDraft } from './pendingDrafts'

export function startExamDraft(teacherId: number, paperId: number | null = null, kind: 'exam' | 'homework' = 'exam') {
    if (paperId === null) return '/teacher-exams/new'
    const key = randomUuid()
    const fields = {
        ...emptyExamDraft,
        paper_id: paperId,
        kind,
        homework_mode: kind === 'homework' ? 'next_lesson' as const : null,
    }
    writePendingDraft(teacherId, { key, examId: null, version: null, fields, base: fields })
    return `/teacher-exams/new?draft=${key}&start=1`
}
