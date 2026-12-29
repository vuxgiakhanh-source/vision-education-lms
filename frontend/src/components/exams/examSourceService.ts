import { authenticatedApi } from '../../features/auth/session/authenticatedApi'

export function examWorkspaceUrl() {
    return window.location.pathname.startsWith('/student-practice') ? '/student/practice' : '/teacher/exams'
}

function sourceFilesUrl() {
    return `${examWorkspaceUrl()}/imports/source-files`
}

export type UploadedExamSource = { source_file_id: number; kind: 'pdf' | 'docx' }
export type ExamSourceInfo = UploadedExamSource & { original_name: string; size_bytes: number }

export async function uploadExamSource(file: File, signal: AbortSignal): Promise<UploadedExamSource> {
    const formData = new FormData()
    formData.append('file', file)

    const { data } = await authenticatedApi.postForm<UploadedExamSource>(
        sourceFilesUrl(),
        formData,
        { signal, timeout: 120_000 },
    )
    return data
}

export async function getExamSource(sourceFileId: number, signal: AbortSignal): Promise<ExamSourceInfo> {
    return (await authenticatedApi.get<ExamSourceInfo>(`${sourceFilesUrl()}/${sourceFileId}`, { signal })).data
}

export async function loadExamSourceContent(sourceFileId: number, signal: AbortSignal): Promise<Blob> {
    return (await authenticatedApi.get<Blob>(`${sourceFilesUrl()}/${sourceFileId}/content`, {
        signal, responseType: 'blob', timeout: 120_000,
    })).data
}

export async function getExamSourceFile(source: ExamSourceInfo, signal: AbortSignal): Promise<File> {
    const data = await loadExamSourceContent(source.source_file_id, signal)
    return new File([data], source.original_name, { type: data.type })
}

export type PdfQuestionKind = 'multiple_choice' | 'true_false' | 'short_answer' | 'unknown'
export type PdfReviewFlag = { code: string; message: string; severity?: 'error' | 'info' }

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
        `${sourceFilesUrl()}/${sourceFileId}/review`,
        { signal, timeout: 30_000 },
    )
    return data
}

export type DocxReviewBlock = {
    kind: 'text' | 'formula' | 'image' | 'table'
    text: string
    ref: string
    latex: string
    needs_conversion: boolean
    rows?: DocxReviewBlock[][][]
}

export type DocxReviewQuestion = {
    import_tags?: { knowledge: string; type: string; level: string } | null
    number: number
    kind: PdfQuestionKind
    stem: DocxReviewBlock[]
    options: Record<string, DocxReviewBlock[]>
    answer: { status: 'suggested' | 'conflict' | 'missing'; value: string | Record<string, boolean> | null }
    flags: PdfReviewFlag[]
    // Tệp có lời giải cho câu này (kể cả lời giải tự luận). Đề đã lưu dựng lại không có trường này.
    has_solution?: boolean
}

export type DocxReviewResult = {
    // exam: tệp gộp nhiều đề ("ĐỀ 1", "ĐỀ 2"...), phần thuộc đề thứ mấy. Thiếu thì coi là đề 1.
    sections: { title: string; exam?: number; questions: DocxReviewQuestion[]; flags?: PdfReviewFlag[] }[]
    flags: PdfReviewFlag[]
    exam_code?: string | null
}

export async function loadDocxReview(sourceFileId: number, signal: AbortSignal): Promise<DocxReviewResult> {
    const { data } = await authenticatedApi.get<DocxReviewResult>(
        `${sourceFilesUrl()}/${sourceFileId}/docx-review`,
        { signal, timeout: 30_000 },
    )
    return data
}

export async function loadDocxReviewImage(sourceFileId: number, reference: string, signal: AbortSignal) {
    const { data } = await authenticatedApi.get<Blob>(
        `${sourceFilesUrl()}/${sourceFileId}/docx-image`,
        { signal, params: { reference }, responseType: 'blob', timeout: 160_000 },
    )
    return data
}

// Máy chủ trả 503 kèm mã khi chưa tạo được bản PDF xem trước của tệp Word.
export type DocxPreviewProblem = 'preview_unavailable' | 'preview_busy' | 'preview_timeout'

const docxPreviewProblems: readonly unknown[] = ['preview_unavailable', 'preview_busy', 'preview_timeout']

// Nhận 503 như một kết quả để bỏ qua vòng gửi lại chung cho 503 (tới 90 giây): máy chủ thiếu LibreOffice là
// tình trạng lâu dài, giao diện phải chuyển ngay sang bản xem nhanh. Request đọc blob nên phần detail cũng là blob.
export async function loadDocxPreviewPdf(sourceFileId: number, signal: AbortSignal): Promise<Blob | DocxPreviewProblem> {
    const { status, data } = await authenticatedApi.get<Blob>(`${sourceFilesUrl()}/${sourceFileId}/preview.pdf`, {
        signal,
        responseType: 'blob',
        timeout: 120_000,
        validateStatus: (httpStatus) => (httpStatus >= 200 && httpStatus < 300) || httpStatus === 503,
    })
    if (status !== 503) return data
    let code: unknown
    try {
        code = (JSON.parse(await data.text()) as { detail?: { code?: unknown } }).detail?.code
    } catch {
        code = undefined
    }
    if (docxPreviewProblems.includes(code)) return code as DocxPreviewProblem
    throw new Error('Máy chủ chưa tạo được bản xem tệp Word.')
}
