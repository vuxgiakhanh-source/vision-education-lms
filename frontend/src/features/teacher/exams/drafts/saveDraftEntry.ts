import { createExamDraft, draftErrorStatus, getExamDraft, toDraftFields, updateExamDraft, type ExamDraft, type ExamDraftFields } from './services/draftService'
import { mergeDraftEdits, sameDraftFields } from './mergeDraftEdits'
import type { PendingExamDraft } from './pendingDrafts'

// Nội dung tab này đã gửi đi nhưng chưa nhận được phản hồi (mạng chậm, quá 15 giây). Máy chủ có thể đã ghi
// rồi; khi gặp 409 mà bản trên máy chủ trùng một nội dung trong danh sách này thì đó là lần ghi của chính tab
// này, không phải thay đổi "ở tab khác".
export type SentFields = { remember: (fields: ExamDraftFields) => void; wasSent: (fields: ExamDraftFields) => boolean }

export type DraftConflict = { draft: PendingExamDraft; server: ExamDraft; fields: string[] }

/** Cùng một bản sửa: cùng bản nháp và cùng tab ghi. */
export function sameDraftEntry(a: PendingExamDraft, b: PendingExamDraft) {
    return a.key === b.key && a.writer === b.writer
}

/**
 * Ghi một bản sửa lên máy chủ: tạo nháp nếu chưa có, gặp 409 thì tải bản mới, ghép phần cô sửa rồi gửi lại.
 * Hai bên cùng sửa một ô thì trả về `conflict` để cô chọn.
 */
export async function saveDraftEntry(
    draft: PendingExamDraft,
    known: ExamDraft | null,
    onId: (id: number) => void,
    sent: SentFields,
): Promise<{ saved: ExamDraft; conflict?: undefined } | { conflict: DraftConflict; saved?: undefined }> {
    let latest = known
    const id = latest?.exam_id ?? draft.examId ?? (await createExamDraft(draft.fields, draft.key))
    onId(id)
    if (!latest && draft.version !== null) {
        try {
            sent.remember(draft.fields)
            return { saved: await updateExamDraft(id, draft.version, draft.fields) }
        } catch (error) {
            if (draftErrorStatus(error) !== 409) throw error
        }
    }

    while (true) {
        latest ??= await getExamDraft(id)
        const remote = toDraftFields(latest)
        // Bản trên máy chủ là lần ghi trước của chính tab này: lấy nó làm gốc, chỉ gửi phần mới sửa sau đó.
        const base = sent.wasSent(remote)
            ? remote
            : (draft.base ?? (draft.version === latest.version ? remote : undefined))
        const { fields, conflicts } = mergeDraftEdits(base, draft.fields, remote)
        if (conflicts.length) return { conflict: { draft, server: latest, fields: conflicts } }
        if (sameDraftFields(fields, remote)) return { saved: latest }
        try {
            sent.remember(fields)
            return { saved: await updateExamDraft(id, latest.version, fields) }
        } catch (error) {
            if (draftErrorStatus(error) !== 409) throw error
            latest = null
        }
    }
}
