'use client'

import { isAxiosError } from 'axios'
import { CloudUpload, Eye, FileText, FileUp, FolderOpen, Trash2 } from 'lucide-react'
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react'
import { getExamSource, getExamSourceFile, uploadExamSource, type ExamSourceInfo } from '../../imports/services/sourceFileService'
import type { AttachedExamPaper } from '../../imports/review/services/reviewPaperService'

const MAX_SOURCE_BYTES = 50_000_000
const fileTooLargeMessage = 'Tệp đề vượt quá giới hạn 50 MB.'
const fileNumber = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 })

function formatFileSize(bytes: number) {
    if (bytes >= 1_000_000) return `${fileNumber.format(bytes / 1_000_000)} MB`
    if (bytes >= 1_000) return `${fileNumber.format(bytes / 1_000)} KB`
    return `${fileNumber.format(bytes)} B`
}

export function TeacherExamSourceUpload({
    attachedPaper,
    sourceFileId,
    onReview,
    openReviewRef,
    confirmDiscardReview,
    onSourceChange,
}: {
    attachedPaper: AttachedExamPaper | null
    sourceFileId: number | null
    onReview: (file: File, source: ExamSourceInfo) => void
    openReviewRef: Ref<() => Promise<void>>
    // Hỏi trước khi bỏ đáp án đã nhập ở màn duyệt của tệp cũ; trả false nếu cô chọn ở lại.
    confirmDiscardReview: () => boolean
    // Tệp nguồn đổi hoặc bị bỏ: màn duyệt của tệp cũ không còn dùng được.
    onSourceChange: (sourceFileId: number | null) => void
}) {
    const input = useRef<HTMLInputElement>(null)
    const chooseButton = useRef<HTMLButtonElement>(null)
    const previewButton = useRef<HTMLButtonElement>(null)
    const upload = useRef<AbortController | null>(null)
    const [currentFile, setCurrentFile] = useState<{ file: File; source: ExamSourceInfo } | null>(null)
    const [restored, setRestored] = useState<{ id: number; source: ExamSourceInfo | 'failed' } | null>(null)
    const [revision, setRevision] = useState(0)
    const current = currentFile?.source.source_file_id === sourceFileId ? currentFile : null
    const loaded = restored?.id === sourceFileId ? restored.source : null
    const source = current?.source ?? (loaded === 'failed' ? null : loaded)
    const selectedPaper = attachedPaper?.sourceFileId === sourceFileId ? attachedPaper : null
    const [uploadingName, setUploadingName] = useState('')
    const [errorMessage, setErrorMessage] = useState('')
    const uploading = Boolean(uploadingName)
    const [opening, setOpening] = useState(false)
    const busy = uploading || opening

    useEffect(() => () => upload.current?.abort(), [])

    useEffect(() => {
        if (!sourceFileId || current) return
        const controller = new AbortController()
        void getExamSource(sourceFileId, controller.signal).then(
            (source) => { if (!controller.signal.aborted) setRestored({ id: sourceFileId, source }) },
            () => { if (!controller.signal.aborted) setRestored({ id: sourceFileId, source: 'failed' }) },
        )
        return () => controller.abort()
    }, [sourceFileId, current, revision])

    async function uploadFiles(files: FileList | null) {
        if (!files?.length || upload.current) return
        if (files.length !== 1) {
            setErrorMessage('Chọn một tệp đề mỗi lần.')
            return
        }

        const file = files[0]
        if (file.size > MAX_SOURCE_BYTES) {
            setErrorMessage(fileTooLargeMessage)
            return
        }

        const controller = new AbortController()
        upload.current = controller
        setUploadingName(file.name)
        setErrorMessage('')

        try {
            const source = await uploadExamSource(file, controller.signal)
            if (!controller.signal.aborted) {
                setCurrentFile({ file, source: { ...source, original_name: file.name, size_bytes: file.size } })
                onSourceChange(source.source_file_id)
                if (!sourceFileId) requestAnimationFrame(() => previewButton.current?.focus())
            }
        } catch (error) {
            if (controller.signal.aborted) return
            const response = isAxiosError<{ detail?: unknown }>(error) ? error.response : undefined
            const detail = response?.data?.detail
            if (response?.status === 413) setErrorMessage(fileTooLargeMessage)
            else if (typeof detail === 'string') setErrorMessage(detail)
            else setErrorMessage('Chưa tải được tệp đề. Hãy thử lại.')
        } finally {
            upload.current = null
            if (!controller.signal.aborted) setUploadingName('')
        }
    }

    function removeFile() {
        if (!confirmDiscardReview()) return
        onSourceChange(null)
        setCurrentFile(null)
        setRestored(null)
        setErrorMessage('')
        requestAnimationFrame(() => chooseButton.current?.focus())
    }

    async function openReview() {
        if (!sourceFileId || upload.current) return
        if (current) {
            onReview(current.file, current.source)
            return
        }
        const controller = new AbortController()
        upload.current = controller
        setOpening(true)
        setErrorMessage('')
        try {
            const reviewSource = source ?? await getExamSource(sourceFileId, controller.signal)
            const file = await getExamSourceFile(reviewSource, controller.signal)
            if (!controller.signal.aborted) {
                setCurrentFile({ file, source: reviewSource })
                onReview(file, reviewSource)
            }
        } catch {
            if (!controller.signal.aborted) setErrorMessage('Chưa mở được tệp đề. Hãy thử xem lại.')
        } finally {
            upload.current = null
            if (!controller.signal.aborted) setOpening(false)
        }
    }

    useImperativeHandle(openReviewRef, () => openReview)

    return (
        <>
            <div
                className="exam-dropzone"
                id="exam-event-dropzone"
                hidden={sourceFileId !== null}
                onDragOver={(event) => {
                    event.preventDefault()
                    if (!busy) event.currentTarget.dataset.dragging = ''
                }}
                onDragLeave={(event) => {
                    if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget))
                        delete event.currentTarget.dataset.dragging
                }}
                onDrop={(event) => {
                    event.preventDefault()
                    delete event.currentTarget.dataset.dragging
                    void uploadFiles(event.dataTransfer.files)
                }}
            >
                <CloudUpload aria-hidden="true" />
                <div>
                    <strong>Kéo thả tệp đề thi</strong>
                    <p id="exam-event-file-hint">PDF, DOCX · Tối đa 50 MB</p>
                </div>
                <button
                    ref={chooseButton}
                    className="exam-button"
                    id="exam-event-file-choose"
                    type="button"
                    disabled={uploading}
                    aria-describedby="exam-event-file-hint"
                    onClick={() => input.current?.click()}
                >
                    <FolderOpen aria-hidden="true" />
                    Chọn tệp
                </button>
            </div>
            <input
                ref={input}
                id="exam-event-file-input"
                type="file"
                accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                hidden
                onChange={(event) => {
                    void uploadFiles(event.currentTarget.files)
                    event.currentTarget.value = ''
                }}
            />
            <p className={errorMessage ? 'exam-wizard-error' : 'sr-only'} role="alert">{errorMessage}</p>
            {sourceFileId !== null && (
                <div className="exam-upload-file" id="exam-event-file-row">
                    <span className="exam-icon"><FileText aria-hidden="true" /></span>
                    <div className="exam-upload-file-copy">
                        <strong id="exam-event-file-name">{source?.original_name ?? 'Tệp đề đã tải'}</strong>
                        <p id="exam-event-file-meta">
                            {source
                                ? `${formatFileSize(source.size_bytes)} · ${selectedPaper ? 'Đã chọn cho kỳ thi' : 'Chờ duyệt'}`
                                : loaded === 'failed' ? 'Chưa đọc được thông tin tệp.' : 'Đang lấy thông tin tệp…'}
                        </p>
                        {selectedPaper && (
                            <p className="exam-review-note">
                                {selectedPaper.title}
                                {selectedPaper.missing > 0 && ` · Còn ${selectedPaper.missing} câu thiếu đáp án`}
                            </p>
                        )}
                    </div>
                    <div className="exam-upload-file-actions" role="group" aria-label="Thao tác với tệp đề thi">
                        {loaded === 'failed' && !source && (
                            <button className="exam-button" type="button" disabled={busy} onClick={() => {
                                setRestored(null)
                                setRevision(value => value + 1)
                            }}>Thử lại</button>
                        )}
                        <button
                            ref={previewButton}
                            className="exam-button"
                            type="button"
                            id="exam-event-file-preview"
                            aria-label="Xem & duyệt đề"
                            title="Xem & duyệt đề"
                            disabled={busy || !source}
                            onClick={() => void openReview()}
                        >
                            <Eye aria-hidden="true" />
                        </button>
                        <button
                            className="exam-button"
                            type="button"
                            id="exam-event-file-replace"
                            aria-label="Đổi tệp"
                            title="Đổi tệp"
                            disabled={busy}
                            onClick={() => {
                                if (confirmDiscardReview()) input.current?.click()
                            }}
                        >
                            <FileUp aria-hidden="true" />
                        </button>
                        <button
                            className="exam-button"
                            type="button"
                            id="exam-event-file-remove"
                            aria-label="Bỏ tệp"
                            title="Bỏ tệp"
                            disabled={busy}
                            onClick={removeFile}
                        >
                            <Trash2 aria-hidden="true" />
                        </button>
                    </div>
                </div>
            )}
            <p className={busy ? 'exam-wizard-selection' : 'sr-only'} role="status">
                {uploading ? `Đang tải ${uploadingName}…` : opening ? 'Đang mở tệp để duyệt…'
                    : selectedPaper ? `Đã chọn ${selectedPaper.title} cho kỳ thi.`
                    : source ? `Đã tải tệp nháp ${source.original_name}.` : ''}
            </p>
        </>
    )
}
