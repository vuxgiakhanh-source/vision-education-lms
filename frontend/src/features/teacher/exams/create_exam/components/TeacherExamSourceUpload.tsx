'use client'

import { CloudUpload, Eye, FileText, FileUp, FolderOpen, Trash2 } from 'lucide-react'
import { useImperativeHandle, useRef, type Ref } from 'react'
import { useTeacherExamSource } from '../useTeacherExamSource'
import type { ExamSourceInfo } from '../../../../../components/exams/examSourceService'
import type { AttachedExamPaper } from '../../imports/review/services/reviewPaperService'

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
    confirmDiscardReview: () => Promise<boolean>
    // Tệp nguồn đổi hoặc bị bỏ: màn duyệt của tệp cũ không còn dùng được.
    onSourceChange: (sourceFileId: number | null) => void
}) {
    const input = useRef<HTMLInputElement>(null)
    const chooseButton = useRef<HTMLButtonElement>(null)
    const previewButton = useRef<HTMLButtonElement>(null)
    const selectedPaper = attachedPaper?.sourceFileId === sourceFileId ? attachedPaper : null
    const {
        limit, source, loadFailed, uploading, uploadingName, opening, busy, errorMessage,
        uploadFiles, removeFile, openReview, retrySource,
    } = useTeacherExamSource({ sourceFileId, onReview, onSourceChange })

    function focusPreview() {
        previewButton.current?.focus()
    }

    async function removeSource() {
        if (!await confirmDiscardReview()) return
        removeFile()
        requestAnimationFrame(() => chooseButton.current?.focus())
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
                    void uploadFiles(event.dataTransfer.files, focusPreview)
                }}
            >
                <CloudUpload aria-hidden="true" />
                <div>
                    <strong>Kéo thả tệp đề thi</strong>
                    <p id="exam-event-file-hint">PDF, DOCX · Tối đa {limit} MB</p>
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
                    void uploadFiles(event.currentTarget.files, focusPreview)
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
                                : loadFailed ? 'Chưa đọc được thông tin tệp.' : 'Đang lấy thông tin tệp…'}
                        </p>
                        {selectedPaper && (
                            <p className="exam-review-note">
                                {selectedPaper.title}
                                {selectedPaper.missing > 0 && ` · Còn ${selectedPaper.missing} câu thiếu đáp án`}
                            </p>
                        )}
                    </div>
                    <div className="exam-upload-file-actions" role="group" aria-label="Thao tác với tệp đề thi">
                        {loadFailed && (
                            <button className="exam-button" type="button" disabled={busy} onClick={retrySource}>Thử lại</button>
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
                            onClick={async () => {
                                if (await confirmDiscardReview()) input.current?.click()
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
                            onClick={removeSource}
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
