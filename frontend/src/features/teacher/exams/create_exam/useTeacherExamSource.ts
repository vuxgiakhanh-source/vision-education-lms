import { useEffect, useRef, useState } from 'react'
import { isAxiosError } from 'axios'
import { getExamSource, getExamSourceFile, uploadExamSource, type ExamSourceInfo } from '../../../../components/exams/examSourceService'

import { useUploadLimits } from '../../../../components/ActivityPulse'

type SourceOptions = {
    sourceFileId: number | null
    onReview: (file: File, source: ExamSourceInfo) => void
    onSourceChange: (sourceFileId: number | null) => void
}

export function useTeacherExamSource({ sourceFileId, onReview, onSourceChange }: SourceOptions) {
    const { exam_mb: limit } = useUploadLimits()
    const fileTooLargeMessage = `Tệp đề vượt quá giới hạn ${limit} MB.`
    const upload = useRef<AbortController | null>(null)
    const [currentFile, setCurrentFile] = useState<{ file: File; source: ExamSourceInfo } | null>(null)
    const [restored, setRestored] = useState<{ id: number; source: ExamSourceInfo | 'failed' } | null>(null)
    const [revision, setRevision] = useState(0)
    const current = currentFile?.source.source_file_id === sourceFileId ? currentFile : null
    const loaded = restored?.id === sourceFileId ? restored.source : null
    const source = current?.source ?? (loaded === 'failed' ? null : loaded)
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

    async function uploadFiles(files: FileList | null, onFirstUpload: () => void) {
        if (!files?.length || upload.current) return
        if (files.length !== 1) {
            setErrorMessage('Chọn một tệp đề mỗi lần.')
            return
        }

        const file = files[0]
        if (file.size > limit * 1_000_000) {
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
                if (!sourceFileId) requestAnimationFrame(onFirstUpload)
            }
        } catch (error) {
            if (controller.signal.aborted) return
            const response = isAxiosError<{ detail?: unknown }>(error) ? error.response : undefined
            const detail = response?.data?.detail
            if (typeof detail === 'string') setErrorMessage(detail)
            else if (response?.status === 413) setErrorMessage(fileTooLargeMessage)
            else setErrorMessage('Chưa tải được tệp đề. Hãy thử lại.')
        } finally {
            upload.current = null
            if (!controller.signal.aborted) setUploadingName('')
        }
    }

    function removeFile() {
        onSourceChange(null)
        setCurrentFile(null)
        setRestored(null)
        setErrorMessage('')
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

    function retrySource() {
        setRestored(null)
        setRevision(value => value + 1)
    }

    return {
        limit, source, loadFailed: loaded === 'failed' && !source, uploading, uploadingName, opening, busy,
        errorMessage, uploadFiles, removeFile, openReview, retrySource,
    }
}
