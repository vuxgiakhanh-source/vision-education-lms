'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
    ArrowLeftRight,
    CalendarPlus,
    CircleAlert,
    FileText,
    Layers,
    MonitorCheck,
    Settings,
    Upload,
} from 'lucide-react'
import { useAuthProfile } from '../../../auth/guards/AuthGuard'
import { listExamBankChoices, type ExamBankChoice } from '../exam_bank/examBankService'
import type { UploadedExamSource } from '../imports/sourceFileService'
import { TeacherExamAudience } from './TeacherExamAudience'
import { TeacherDocxReview } from '../imports/review/TeacherDocxReview'
import { TeacherExamSchedule } from './TeacherExamSchedule'
import { TeacherExamSourceUpload } from './TeacherExamSourceUpload'
import { TeacherPdfReview } from '../imports/review/TeacherPdfReview'
import { getAttachedExamPaper, type AttachedExamPaper } from '../imports/review/reviewPaperService'
import { examPublishProblems } from '../drafts/draftService'
import { useExamDraft } from '../drafts/useExamDraft'
import '../TeacherExamForm.css'
import '../imports/review/TeacherExamReview.css'
import './TeacherCreateExamPage.css'

type Props = { examId: number | null; draftKey: string | null; start: boolean }

const saveMessage = {
    idle: '',
    loading: '',
    gone: '',
    loadFailed: '',
    pending: 'Đang chờ lưu…',
    saving: 'Đang lưu…',
    saved: 'Đã lưu bản nháp.',
    local: 'Đã lưu trên thiết bị này. Bản nháp chưa đồng bộ lên hệ thống.',
    error: 'Chưa lưu được. Hãy thử lưu lại trước khi rời trang.',
    conflict: 'Bản nháp đã được cập nhật ở nơi khác.',
    invalid: 'Kiểm tra lại thông tin chưa hợp lệ.',
    deleting: 'Đang xóa bản nháp…',
    deleteFailed: 'Chưa xóa được bản nháp. Hãy thử lại.',
    signedOut: 'Phiên đăng nhập đã thay đổi nên chưa lưu được. Thay đổi vẫn giữ trên máy này; đăng nhập lại rồi bấm Thử lưu lại.',
}

const leaveReviewMessage = 'Đáp án đã nhập ở màn duyệt đề chưa được lưu và sẽ mất. Vẫn tiếp tục?'

const sourceOptions = [
    { value: 'upload', label: 'Tải file đề thi', Icon: Upload },
    { value: 'library', label: 'Chọn từ Kho đề & câu hỏi', Icon: Layers },
] as const

const sectionAlert = (
    <span className="exam-section-alert">
        <CircleAlert aria-hidden="true" />
        <span className="sr-only"> — Cần kiểm tra</span>
    </span>
)

export function TeacherCreateExamPage(props: Props) {
    const profile = useAuthProfile()
    if (!profile) return null
    return (
        <TeacherExamDraftEditor
            key={`${props.examId ?? ''}:${props.draftKey ?? ''}`}
            {...props}
            teacherId={profile.id}
        />
    )
}

function TeacherExamDraftEditor({ teacherId, examId, draftKey, start }: Props & { teacherId: number }) {
    const router = useRouter()
    const draft = useExamDraft(teacherId, examId, draftKey, start)
    const { status, flush } = draft
    const [review, setReview] = useState<{ file: File; url: string; source: UploadedExamSource } | null>(null)
    const [reviewOpen, setReviewOpen] = useState(false)
    const [reviewDirty, setReviewDirty] = useState(false)
    const [attachedPaper, setAttachedPaper] = useState<AttachedExamPaper | null>(null)
    const reviewUrl = review?.url
    const { paper_id: paperId, source_file_id: sourceFileId } = draft.fields
    const reviewingCurrentSource = reviewOpen && review?.source.source_file_id === sourceFileId

    useEffect(() => {
        if (reviewUrl) return () => URL.revokeObjectURL(reviewUrl)
    }, [reviewUrl])

    useEffect(() => {
        if (!paperId || !sourceFileId || attachedPaper?.id === paperId) return
        const controller = new AbortController()
        void getAttachedExamPaper(paperId, controller.signal).then((paper) => {
            if (!controller.signal.aborted) setAttachedPaper(paper)
        }).catch(() => {})
        return () => controller.abort()
    }, [paperId, sourceFileId, attachedPaper?.id])

    useEffect(() => {
        if (!reviewDirty) return
        const warnBeforeUnload = (event: BeforeUnloadEvent) => {
            event.preventDefault()
            event.returnValue = ''
        }
        // Chặn mọi liên kết trong ứng dụng (đường dẫn, nút Quay lại, menu bên) trước khi Next.js chuyển trang.
        const confirmLeave = (event: MouseEvent) => {
            if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
            const link = event.target instanceof Element ? event.target.closest('a[href]') : null
            if (!(link instanceof HTMLAnchorElement) || link.target === '_blank' || link.hasAttribute('download')) return
            const next = new URL(link.href, window.location.href)
            if (next.origin !== window.location.origin) return
            if (next.pathname === window.location.pathname && next.search === window.location.search) return
            if (window.confirm(leaveReviewMessage)) return
            event.preventDefault()
            event.stopPropagation()
        }
        window.addEventListener('beforeunload', warnBeforeUnload)
        document.addEventListener('click', confirmLeave, true)
        return () => {
            window.removeEventListener('beforeunload', warnBeforeUnload)
            document.removeEventListener('click', confirmLeave, true)
        }
    }, [reviewDirty])

    function confirmDiscardReview() {
        return !reviewDirty || window.confirm(leaveReviewMessage)
    }

    function changeSource(nextSourceFileId: number | null, nextPaperId?: number | null) {
        if (nextPaperId === undefined && nextSourceFileId === sourceFileId) return
        setReview(null)
        setReviewOpen(false)
        setReviewDirty(false)
        draft.editFields({ paper_id: nextPaperId ?? null, source_file_id: nextSourceFileId })
        void flush()
    }

    function openReview(file: File, source: UploadedExamSource) {
        if (review?.file !== file) {
            const original = source.kind === 'pdf' ? file.slice(0, file.size, 'application/pdf') : file
            setReview({ file, source, url: URL.createObjectURL(original) })
            setReviewDirty(false)
        }
        setReviewOpen(true)
    }

    function closeReview() {
        setReviewOpen(false)
        requestAnimationFrame(() => document.getElementById('exam-event-file-preview')?.focus())
    }

    function usePaper(paper: AttachedExamPaper, otherEdits: boolean) {
        draft.edit('paper_id', paper.id)
        setAttachedPaper(paper)
        setReviewDirty(otherEdits)
        closeReview()
        void flush()
    }

    return (
        <main className="teacher-reference-main" data-exam-review={reviewingCurrentSource ? '' : undefined}>
            <div id="teacher-exams-view">
                <div className="exam-wizard" id="exam-wizard" hidden={reviewingCurrentSource}>
                    <header className="teacher-page-heading detail-id">
                        <nav className="detail-path" aria-label="Vị trí trong Phòng thi ảo">
                            <ol>
                                <li>
                                    <Link
                                        className="teacher-page-title"
                                        href="/teacher-exams"
                                        onClick={() => {
                                            void flush()
                                        }}
                                    >
                                        <span className="teacher-page-icon">
                                            <MonitorCheck aria-hidden="true" />
                                        </span>
                                        Phòng thi ảo
                                    </Link>
                                </li>
                                <li aria-current="page">
                                    <span className="detail-separator" aria-hidden="true" />
                                    <h1 id="exam-event-dialog-title" tabIndex={-1}>
                                        Tạo kỳ thi
                                    </h1>
                                </li>
                            </ol>
                        </nav>
                    </header>
                    {status === 'loading' ? (
                        <p role="status">Đang mở bản nháp…</p>
                    ) : status === 'gone' || status === 'loadFailed' ? (
                        <p role="alert">
                            {status === 'gone'
                                ? 'Kỳ thi nháp này không còn trong danh sách.'
                                : 'Chưa mở được kỳ thi nháp. Hãy tải lại trang.'}
                        </p>
                    ) : (
                        <TeacherExamWizard
                            draft={draft}
                            attachedPaper={attachedPaper?.id === draft.fields.paper_id ? attachedPaper : null}
                            onReview={openReview}
                            confirmDiscardReview={confirmDiscardReview}
                            onSourceChange={changeSource}
                            onPublished={(id) => {
                                setReviewDirty(false)
                                router.replace(`/teacher-exams?created=${id}`)
                            }}
                            onDiscard={async () => {
                                if (window.confirm('Xóa bản nháp này?') && (await draft.discard()))
                                    router.replace('/teacher-exams')
                            }}
                        />
                    )}
                </div>
                {review && review.source.source_file_id === sourceFileId && (
                    // onChange nổi bọt từ mọi ô nhập của màn duyệt (kể cả phiếu đáp án không điều khiển).
                    <div hidden={!reviewingCurrentSource} onChange={() => setReviewDirty(true)}>
                        {review.source.kind === 'docx' ? (
                            <TeacherDocxReview key={review.url} url={review.url} file={review.file} filename={review.file.name}
                                savedPaperId={paperId} sourceFileId={review.source.source_file_id} open={reviewOpen} onBack={closeReview} onUsePaper={usePaper} />
                        ) : (
                            <TeacherPdfReview key={review.url} pdfUrl={review.url} filename={review.file.name}
                                savedPaperId={paperId} sourceFileId={review.source.source_file_id} open={reviewOpen} onBack={closeReview} onUsePaper={usePaper} />
                        )}
                    </div>
                )}
            </div>
        </main>
    )
}

function TeacherExamWizard({
    draft,
    attachedPaper,
    onDiscard,
    onReview,
    confirmDiscardReview,
    onSourceChange,
    onPublished,
}: {
    draft: ReturnType<typeof useExamDraft>
    attachedPaper: AttachedExamPaper | null
    onDiscard: () => Promise<void>
    onReview: (file: File, source: UploadedExamSource) => void
    confirmDiscardReview: () => boolean
    onSourceChange: (sourceFileId: number | null, paperId?: number | null) => void
    onPublished: (id: number) => void
}) {
    const { fields, status, message, invalidField, hasDraft, edit, flush, retry, resolveConflict, publish } = draft
    const [source, setSource] = useState<(typeof sourceOptions)[number]['value']>(
        fields.paper_id && !fields.source_file_id ? 'library' : 'upload',
    )
    const uploadedPaper = fields.source_file_id !== null && attachedPaper?.sourceFileId === fields.source_file_id
        ? attachedPaper : null
    const selectedPaperId = source === 'upload' ? uploadedPaper?.id ?? null : fields.source_file_id === null ? fields.paper_id : null
    const readiness = examPublishProblems({ ...fields, paper_id: selectedPaperId }, { missingAnswers: uploadedPaper?.missing })
    const [publishing, setPublishing] = useState(false)
    const [problems, setProblems] = useState<{ message: string; openReview?: boolean }[]>([])
    const problemsDialog = useRef<HTMLDialogElement>(null)
    const openSourceReview = useRef<() => Promise<void>>(null)
    const [papers, setPapers] = useState<ExamBankChoice[] | 'loading' | 'failed'>('loading')
    const [paperToPick, setPaperToPick] = useState<number | null>(null)
    const picker = useRef<HTMLDialogElement>(null)
    const selectedPaper = Array.isArray(papers)
        ? papers.find((paper) => paper.paper_id === fields.paper_id)
        : undefined
    const fallbackPaperTitle = fields.paper_id ? `Đề đã chọn (${fields.paper_id})` : 'Chưa chọn đề'
    const paperTitle = selectedPaper?.title ?? attachedPaper?.title ?? fallbackPaperTitle
    const description = fields.description ?? ''
    const canRetry = status === 'local' || status === 'error' || status === 'invalid' || status === 'signedOut'

    useEffect(() => {
        const controller = new AbortController()
        listExamBankChoices(controller.signal)
            .then(setPapers)
            .catch(() => {
                if (!controller.signal.aborted) setPapers('failed')
            })
        return () => controller.abort()
    }, [])

    useEffect(() => {
        const dialog = problemsDialog.current
        if (problems.length > 0 && dialog && !dialog.open) dialog.showModal()
    }, [problems])

    function openPicker() {
        setPaperToPick(fields.paper_id)
        picker.current?.showModal()
    }

    function openReviewFromProblems() {
        problemsDialog.current?.close()
        setSource('upload')
        void openSourceReview.current?.()
    }

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (publishing) return
        const missing = Object.entries(readiness).flatMap(([section, messages]) =>
            messages.map((message) => ({ message, openReview: section === 'paper' && source === 'upload' && fields.source_file_id !== null })),
        )
        if (missing.length) {
            setProblems(missing)
            return
        }
        if (!hasDraft) edit('title', fields.title)
        setPublishing(true)
        const outcome = await publish()
        setPublishing(false)
        if ('result' in outcome) {
            onPublished(outcome.result.exam_id)
            return
        }
        setProblems(outcome.problems.map((message) => ({ message })))
    }

    return (
        <form
            id="exam-event-form"
            className="exam-wizard-form"
            noValidate
            onSubmit={(event) => {
                void submit(event)
            }}
            inert={status === 'deleting' || publishing}
        >
            <div className="exam-wizard-layout">
                <div className="exam-create-sections">
                    <section className="exam-card exam-fields" aria-labelledby="exam-event-info-title">
                        <header className="exam-card-head">
                            <h2 id="exam-event-info-title">
                                <FileText aria-hidden="true" />
                                Thông tin kỳ thi
                                {(readiness.title.length > 0 || readiness.paper.length > 0) && sectionAlert}
                            </h2>
                        </header>
                        <label>
                            <span>
                                Tên kỳ thi{' '}
                                <span className="exam-required" aria-hidden="true">
                                    *
                                </span>
                            </span>
                            <input
                                name="title"
                                required
                                maxLength={100}
                                placeholder="Ví dụ: Kiểm tra chương Đạo hàm – Khối 12"
                                value={fields.title ?? ''}
                                onChange={(event) => edit('title', event.target.value)}
                            />
                        </label>
                        <div className="exam-wizard-desc">
                            <label htmlFor="exam-event-description">Mô tả (tùy chọn)</label>
                            <textarea
                                id="exam-event-description"
                                name="description"
                                rows={2}
                                maxLength={200}
                                placeholder="Nhập nội dung, phạm vi kiến thức hoặc lưu ý cho học sinh…"
                                value={description}
                                onChange={(event) => edit('description', event.target.value)}
                            />
                            <output id="exam-event-description-count" htmlFor="exam-event-description">
                                {description.length} / 200
                            </output>
                        </div>
                        <fieldset className="exam-source-fieldset">
                            <legend>
                                Nguồn đề thi{' '}
                                <span className="exam-required" aria-hidden="true">
                                    *
                                </span>
                            </legend>
                            <div className="exam-source-options">
                                {sourceOptions.map(({ value, label, Icon }) => (
                                    <label key={value}>
                                        <input
                                            type="radio"
                                            name="source"
                                            value={value}
                                            checked={source === value}
                                            onChange={() => setSource(value)}
                                        />
                                        <Icon aria-hidden="true" />
                                        {label}
                                    </label>
                                ))}
                            </div>
                            <div
                                className="exam-upload-panel"
                                data-source-panel="upload"
                                hidden={source !== 'upload'}
                            >
                                <TeacherExamSourceUpload
                                    attachedPaper={uploadedPaper}
                                    sourceFileId={fields.source_file_id}
                                    onReview={onReview}
                                    openReviewRef={openSourceReview}
                                    confirmDiscardReview={confirmDiscardReview}
                                    onSourceChange={onSourceChange}
                                />
                            </div>
                            <div data-source-panel="library" hidden={source !== 'library'}>
                                <div className="exam-wizard-paper" data-invalid={invalidField === 'paper_id' || undefined}>
                                    <div className="exam-wizard-paper-copy">
                                        <span className="exam-icon">
                                            <FileText aria-hidden="true" />
                                        </span>
                                        <div>
                                            <strong id="exam-event-paper-title">{paperTitle}</strong>
                                            <p className={invalidField === 'paper_id' ? 'exam-wizard-error' : undefined}>
                                                {invalidField === 'paper_id'
                                                    ? message
                                                    : fields.paper_id
                                                      ? 'Đề đã gắn vào bản nháp.'
                                                      : 'Chọn một đề từ kho đề.'}
                                            </p>
                                        </div>
                                    </div>
                                    <div className="exam-wizard-paper-actions">
                                        <button
                                            className="exam-button"
                                            type="button"
                                            onClick={openPicker}
                                        >
                                            <ArrowLeftRight aria-hidden="true" />
                                            {fields.paper_id ? 'Đổi đề' : 'Chọn đề'}
                                        </button>
                                    </div>
                                </div>
                            </div>
                        </fieldset>
                    </section>
                    <TeacherExamAudience
                        value={fields.audience}
                        onChange={(audience) => edit('audience', audience)}
                        sectionAlert={readiness.audience.length > 0 && sectionAlert}
                    />
                </div>
                <div className="exam-create-sections">
                    <TeacherExamSchedule fields={fields} edit={edit} sectionAlert={readiness.schedule.length > 0 && sectionAlert} />
                    <section className="exam-card exam-config-card" aria-labelledby="exam-config-title">
                        <header className="exam-card-head">
                            <h2 id="exam-config-title">
                                <Settings aria-hidden="true" />
                                Cấu hình kỳ thi
                            </h2>
                        </header>
                        <div className="exam-config-list">
                            <label>
                                <span>Tự động nộp bài khi hết giờ <small>Luôn bật</small></span>
                                <input className="exam-config-switch" type="checkbox" role="switch" {...{ switch: '' }} defaultChecked disabled />
                            </label>
                            <label>
                                <span>Cho phép vào phòng chờ trước 10 phút <small>Đề vẫn mở đúng giờ thi</small></span>
                                <input className="exam-config-switch" type="checkbox" role="switch" {...{ switch: '' }}
                                    checked={fields.early_entry} onChange={(event) => edit('early_entry', event.target.checked)} />
                            </label>
                            <label>
                                <span>Cho học sinh xem đáp án <small>Khi mọi em đã nộp hoặc phòng đã đóng và các lượt đã chốt</small></span>
                                <input className="exam-config-switch" type="checkbox" role="switch" {...{ switch: '' }}
                                    checked={fields.show_correct_answers} onChange={(event) => edit('show_correct_answers', event.target.checked)} />
                            </label>
                            <label>
                                <span>Lưu đề vào Kho đề &amp; câu hỏi <small>Đề mới tải vào Kho khi phát hành</small></span>
                                <input className="exam-config-switch" type="checkbox" role="switch" {...{ switch: '' }}
                                    checked={fields.save_to_bank} onChange={(event) => edit('save_to_bank', event.target.checked)} />
                            </label>
                        </div>
                        <p className="exam-config-preview">Điểm hiện ngay sau khi chấm.</p>
                    </section>
                </div>
            </div>
            <footer className="exam-wizard-footer">
                <div className="exam-save-feedback">
                    <p role="status">
                        {publishing
                            ? 'Đang tạo kỳ thi…'
                            : status === 'conflict' || status === 'invalid' || status === 'signedOut'
                              ? message || saveMessage[status]
                              : saveMessage[status]}
                    </p>
                </div>
                {canRetry && (
                    <button
                        className="exam-button"
                        type="button"
                        onClick={() => {
                            void retry()
                        }}
                    >
                        Thử lưu lại
                    </button>
                )}
                {status === 'conflict' && (
                    <>
                        <button
                            className="exam-button"
                            type="button"
                            onClick={() => {
                                void resolveConflict('server')
                            }}
                        >
                            Dùng giá trị đã lưu
                        </button>
                        <button
                            className="exam-button"
                            type="button"
                            onClick={() => {
                                void resolveConflict('local')
                            }}
                        >
                            Giữ thay đổi của tôi
                        </button>
                    </>
                )}
                {hasDraft && (
                    <button
                        className="exam-button exam-draft-delete"
                        type="button"
                        onClick={() => {
                            void onDiscard()
                        }}
                    >
                        Xóa bản nháp
                    </button>
                )}
                <Link
                    className="exam-button"
                    href="/teacher-exams"
                    onClick={() => {
                        void flush()
                    }}
                >
                    Quay lại
                </Link>
                <button className="exam-button exam-primary" type="submit" disabled={publishing}>
                    <CalendarPlus aria-hidden="true" />
                    Tạo kỳ thi
                </button>
            </footer>
            <dialog
                className="exam-card exam-publish-dialog"
                ref={problemsDialog}
                aria-labelledby="exam-publish-title"
                aria-describedby="exam-publish-problems"
                onClose={() => setProblems([])}
            >
                <header className="exam-card-head">
                    <h1 id="exam-publish-title">
                        <CircleAlert aria-hidden="true" />
                        Chưa tạo được kỳ thi
                    </h1>
                </header>
                <ul id="exam-publish-problems" className="exam-publish-problems">
                    {problems.map(({ message, openReview }) => (
                        <li key={message}>
                            {openReview ? (
                                <button className="exam-publish-review-action" type="button" onClick={openReviewFromProblems}>
                                    {message}
                                </button>
                            ) : message}
                        </li>
                    ))}
                </ul>
                <div className="exam-paper-picker-actions">
                    <button className="exam-button exam-primary" type="button" autoFocus onClick={() => problemsDialog.current?.close()}>
                        Quay lại chỉnh sửa
                    </button>
                </div>
            </dialog>
            <dialog
                className="exam-card exam-fields exam-paper-picker"
                ref={picker}
                aria-labelledby="exam-paper-picker-title"
            >
                <header className="exam-card-head">
                    <h2 id="exam-paper-picker-title">
                        <Layers aria-hidden="true" />
                        Chọn đề từ Kho đề
                    </h2>
                </header>
                <label>
                    Đề trong kho
                    <select
                        value={paperToPick ?? ''}
                        disabled={!Array.isArray(papers)}
                        onChange={(event) =>
                            setPaperToPick(event.target.value ? Number(event.target.value) : null)
                        }
                    >
                        <option value="">
                            {papers === 'loading'
                                ? 'Đang tải Kho đề…'
                                : papers === 'failed'
                                  ? 'Chưa tải được Kho đề'
                                  : 'Chọn đề đã lưu'}
                        </option>
                        {paperToPick !== null &&
                            (!Array.isArray(papers) ||
                                !papers.some((paper) => paper.paper_id === paperToPick)) && (
                                <option value={paperToPick}>Đề đã chọn ({paperToPick})</option>
                            )}
                        {Array.isArray(papers) &&
                            papers.map((paper) => (
                                <option value={paper.paper_id} key={paper.paper_id}>
                                    {paper.title}
                                </option>
                            ))}
                    </select>
                </label>
                <div className="exam-paper-picker-actions">
                    <button
                        type="button"
                        className="exam-button"
                        onClick={() => picker.current?.close()}
                    >
                        Hủy
                    </button>
                    <button
                        type="button"
                        className="exam-button exam-primary"
                        disabled={!Array.isArray(papers)}
                        onClick={() => {
                            if (!confirmDiscardReview()) return
                            onSourceChange(null, paperToPick)
                            picker.current?.close()
                        }}
                    >
                        Dùng đề này
                    </button>
                </div>
            </dialog>
        </form>
    )
}
