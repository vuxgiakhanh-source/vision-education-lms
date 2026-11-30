import { authenticatedApi } from '../../../auth/session/authenticatedApi'

const SOURCE_FILES_URL = '/teacher/exams/imports/source-files'

export type UploadedExamSource = { source_file_id: number; kind: 'pdf' | 'docx' }
export type ExamSourceInfo = UploadedExamSource & { original_name: string; size_bytes: number }

export async function uploadExamSource(file: File, signal: AbortSignal): Promise<UploadedExamSource> {
    const formData = new FormData()
    formData.append('file', file)

    const { data } = await authenticatedApi.postForm<UploadedExamSource>(
        SOURCE_FILES_URL,
        formData,
        { signal, timeout: 120_000 },
    )
    return data
}

export async function getExamSource(sourceFileId: number, signal: AbortSignal): Promise<ExamSourceInfo> {
    return (await authenticatedApi.get<ExamSourceInfo>(`${SOURCE_FILES_URL}/${sourceFileId}`, { signal })).data
}

export async function loadExamSourceContent(sourceFileId: number, signal: AbortSignal): Promise<Blob> {
    return (await authenticatedApi.get<Blob>(`${SOURCE_FILES_URL}/${sourceFileId}/content`, {
        signal, responseType: 'blob', timeout: 120_000,
    })).data
}

export async function getExamSourceFile(source: ExamSourceInfo, signal: AbortSignal): Promise<File> {
    const data = await loadExamSourceContent(source.source_file_id, signal)
    return new File([data], source.original_name, { type: data.type })
}

export type PdfQuestionKind = 'multiple_choice' | 'true_false' | 'short_answer' | 'unknown'
export type PdfReviewFlag = { code: string; message: string }

export type PdfReviewQuestion = {
    number: number
    kind: PdfQuestionKind
    page: number
    top: number
    stem: { text: string }[]
    flags: PdfReviewFlag[]
}

// exam: tệp gộp nhiều đề, phần thuộc đề thứ mấy (bộ đọc nhận "ĐỀ n" hoặc "PHẦN I" lặp lại). Thiếu thì coi là đề 1.
export type PdfReviewSection = { title: string; kind: PdfQuestionKind; exam?: number; questions: PdfReviewQuestion[] }

export type PdfReviewResult = { sections: PdfReviewSection[]; flags: PdfReviewFlag[] }

export async function loadPdfReview(sourceFileId: number, signal: AbortSignal): Promise<PdfReviewResult> {
    const { data } = await authenticatedApi.get<PdfReviewResult>(
        `${SOURCE_FILES_URL}/${sourceFileId}/review`,
        { signal, timeout: 30_000 },
    )
    return data
}

export type DocxReviewBlock = {
    kind: 'text' | 'formula' | 'image'
    text: string
    ref: string
    latex: string
    needs_conversion: boolean
}

export type DocxReviewQuestion = {
    number: number
    kind: PdfQuestionKind
    stem: DocxReviewBlock[]
    options: Record<string, DocxReviewBlock[]>
    answer: { status: 'suggested' | 'conflict' | 'missing'; value: string | Record<string, boolean> | null }
    flags: PdfReviewFlag[]
}

export type DocxReviewResult = {
    // exam: tệp gộp nhiều đề ("ĐỀ 1", "ĐỀ 2"...), phần thuộc đề thứ mấy. Thiếu thì coi là đề 1.
    sections: { title: string; exam?: number; questions: DocxReviewQuestion[] }[]
    flags: PdfReviewFlag[]
}

export async function loadDocxReview(sourceFileId: number, signal: AbortSignal): Promise<DocxReviewResult> {
    const { data } = await authenticatedApi.get<DocxReviewResult>(
        `${SOURCE_FILES_URL}/${sourceFileId}/docx-review`,
        { signal, timeout: 30_000 },
    )
    return data
}

export async function loadDocxReviewImage(sourceFileId: number, reference: string, signal: AbortSignal) {
    const { data } = await authenticatedApi.get<Blob>(
        `${SOURCE_FILES_URL}/${sourceFileId}/docx-image`,
        { signal, params: { reference }, responseType: 'blob' },
    )
    return data
}
