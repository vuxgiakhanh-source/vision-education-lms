'use client'

import { isAxiosError } from 'axios'
import { CloudUpload, Eye, FileText, FileUp, FolderOpen, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { uploadExamSource, type UploadedExamSource } from '../imports/sourceFileService'

const MAX_SOURCE_BYTES = 50 * 1024 * 1024
const fileTooLargeMessage = 'Tệp đề vượt quá giới hạn 50 MiB.'
const fileNumber = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 })

function formatFileSize(bytes: number) {
    if (bytes >= 1_000_000) return `${fileNumber.format(bytes / 1_000_000)} MB`
    if (bytes >= 1_000) return `${fileNumber.format(bytes / 1_000)} KB`
    return `${fileNumber.format(bytes)} B`
}

export function TeacherExamSourceUpload({
    onReview,
    confirmDiscardReview,
    onSourceChange,
}: {
    onReview: (file: File, source: UploadedExamSource) => void
    // Hỏi trước khi bỏ đáp án đã nhập ở màn duyệt của tệp cũ; trả false nếu cô chọn ở lại.
    confirmDiscardReview: () => boolean
    // Tệp nguồn đổi hoặc bị bỏ: màn duyệt của tệp cũ không còn dùng được.
    onSourceChange: () => void
}) {
    const input = useRef<HTMLInputElement>(null)
    const chooseButton = useRef<HTMLButtonElement>(null)
    const previewButton = useRef<HTMLButtonElement>(null)
    const upload = useRef<AbortController | null>(null)
    const [uploaded, setUploaded] = useState<{ file: File; source: UploadedExamSource } | null>(null)
    const uploadedFile = uploaded?.file
    const [uploadingName, setUploadingName] = useState('')
    const [errorMessage, setErrorMessage] = useState('')
    const uploading = Boolean(uploadingName)

    useEffect(() => () => upload.current?.abort(), [])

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
                onSourceChange()
                setUploaded({ file, source })
                if (!uploadedFile) requestAnimationFrame(() => previewButton.current?.focus())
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
        onSourceChange()
        setUploaded(null)
        setErrorMessage('')
        requestAnimationFrame(() => chooseButton.current?.focus())
    }

    return (
        <>
            <div
                className="exam-dropzone"
                id="exam-event-dropzone"
                hidden={Boolean(uploaded)}
                onDragOver={(event) => {
                    event.preventDefault()
                    if (!uploading) event.currentTarget.dataset.dragging = ''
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
                    <p id="exam-event-file-hint">PDF, DOCX · tối đa 50 MiB</p>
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
            {uploaded && (
                <div className="exam-upload-file" id="exam-event-file-row">
                    <span className="exam-icon"><FileText aria-hidden="true" /></span>
                    <div className="exam-upload-file-copy">
                        <strong id="exam-event-file-name">{uploaded.file.name}</strong>
                        <p id="exam-event-file-meta">{formatFileSize(uploaded.file.size)} · Chờ duyệt</p>
                    </div>
                    <div className="exam-upload-file-actions" role="group" aria-label="Thao tác với tệp đề thi">
                        <button
                            ref={previewButton}
                            className="exam-button"
                            type="button"
                            id="exam-event-file-preview"
                            aria-label="Xem & duyệt đề"
                            title="Xem & duyệt đề"
                            disabled={uploading}
                            onClick={() => onReview(uploaded.file, uploaded.source)}
                        >
                            <Eye aria-hidden="true" />
                        </button>
                        <button
                            className="exam-button"
                            type="button"
                            id="exam-event-file-replace"
                            aria-label="Đổi tệp"
                            title="Đổi tệp"
                            disabled={uploading}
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
                            disabled={uploading}
                            onClick={removeFile}
                        >
                            <Trash2 aria-hidden="true" />
                        </button>
                    </div>
                </div>
            )}
            <p className={uploading ? 'exam-wizard-selection' : 'sr-only'} role="status">
                {uploading ? `Đang tải ${uploadingName}…` : uploadedFile ? `Đã tải tệp nháp ${uploadedFile.name}.` : ''}
            </p>
        </>
    )
}
