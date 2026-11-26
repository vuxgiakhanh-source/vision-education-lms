'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
    ArrowLeftRight,
    CalendarPlus,
    Eye,
    FileText,
    Layers,
    MonitorCheck,
    Pencil,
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
import { missingForPublish } from '../drafts/draftService'
import { useExamDraft } from '../drafts/useExamDraft'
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
    { value: 'manual', label: 'Tạo đề mới', Icon: Pencil },
] as const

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
    // Màn duyệt đề chưa có nút lưu đáp án: mọi thứ cô nhập ở đó chỉ nằm trong bộ nhớ của trang.
    const [reviewDirty, setReviewDirty] = useState(false)
    const reviewUrl = review?.url

    useEffect(() => {
        if (reviewUrl) return () => URL.revokeObjectURL(reviewUrl)
    }, [reviewUrl])

    useEffect(() => {
        if (!reviewDirty) return
        const warnBeforeUnload = (event: BeforeUnloadEvent) => {
            event.preventDefault()
            event.returnValue = ''
        }
        // Chặn mọi liên kết trong ứng dụng (đường dẫn, nút Hủy, menu bên) trước khi Next.js chuyển trang.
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

    function discardReview() {
        setReview(null)
        setReviewOpen(false)
        setReviewDirty(false)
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

    return (
        <main className="teacher-reference-main" data-exam-review={reviewOpen ? '' : undefined}>
            <div id="teacher-exams-view">
                <div className="exam-wizard" id="exam-wizard" hidden={reviewOpen}>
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
                            onReview={openReview}
                            confirmDiscardReview={confirmDiscardReview}
                            onDiscardReview={discardReview}
                            onPublished={() => {
                                setReviewDirty(false)
                                router.replace('/teacher-exams')
                            }}
                            onDiscard={async () => {
                                if (window.confirm('Xóa bản nháp này?') && (await draft.discard()))
                                    router.replace('/teacher-exams')
                            }}
                        />
                    )}
                </div>
                {review && (
                    // onChange nổi bọt từ mọi ô nhập của màn duyệt (kể cả phiếu đáp án không điều khiển).
                    <div hidden={!reviewOpen} onChange={() => setReviewDirty(true)}>
                        {review.source.kind === 'docx' ? (
                            <TeacherDocxReview key={review.url} url={review.url} filename={review.file.name} sourceFileId={review.source.source_file_id} open={reviewOpen} onBack={closeReview} />
                        ) : (
                            <TeacherPdfReview key={review.url} pdfUrl={review.url} sourceFileId={review.source.source_file_id} open={reviewOpen} onBack={closeReview} />
                        )}
                    </div>
                )}
            </div>
        </main>
    )
}

function TeacherExamWizard({
    draft,
    onDiscard,
    onReview,
    confirmDiscardReview,
    onDiscardReview,
    onPublished,
}: {
    draft: ReturnType<typeof useExamDraft>
    onDiscard: () => Promise<void>
    onReview: (file: File, source: UploadedExamSource) => void
    confirmDiscardReview: () => boolean
    onDiscardReview: () => void
    onPublished: () => void
}) {
    const { fields, status, message, invalidField, hasDraft, edit, flush, retry, resolveConflict, publish } = draft
    const [source, setSource] = useState<(typeof sourceOptions)[number]['value']>(
        fields.paper_id ? 'library' : 'upload',
    )
    const [sourceNotice, setSourceNotice] = useState('')
    const [publishing, setPublishing] = useState(false)
    const [problems, setProblems] = useState<string[]>([])
    const [papers, setPapers] = useState<ExamBankChoice[] | 'loading' | 'failed'>('loading')
    const [paperToPick, setPaperToPick] = useState<number | null>(null)
    const picker = useRef<HTMLDialogElement>(null)
    const selectedPaper = Array.isArray(papers)
        ? papers.find((paper) => paper.paper_id === fields.paper_id)
        : undefined
    const fallbackPaperTitle = fields.paper_id ? `Đề đã chọn (${fields.paper_id})` : 'Chưa chọn đề'
    const paperTitle = selectedPaper?.title ?? fallbackPaperTitle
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

    function openPicker() {
        setPaperToPick(fields.paper_id)
        picker.current?.showModal()
    }

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (publishing) return
        const missing = missingForPublish(fields)
        setProblems(missing)
        if (missing.length) {
            requestAnimationFrame(() => document.getElementById('exam-publish-problems')?.focus())
            return
        }
        if (!hasDraft) edit('title', fields.title)
        setPublishing(true)
        const outcome = await publish()
        setPublishing(false)
        if ('result' in outcome) {
            onPublished()
            return
        }
        setProblems(outcome.problems)
        requestAnimationFrame(() => document.getElementById('exam-publish-problems')?.focus())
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
                                            onChange={() => {
                                                setSource(value)
                                                setSourceNotice('')
                                            }}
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
                                    onReview={onReview}
                                    confirmDiscardReview={confirmDiscardReview}
                                    onSourceChange={onDiscardReview}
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
                                                      ? 'Đề trong Kho đề & câu hỏi'
                                                      : 'Chọn một đề từ kho đề.'}
                                            </p>
                                        </div>
                                    </div>
                                    <div className="exam-wizard-paper-actions">
                                        <button
                                            className="exam-button"
                                            type="button"
                                            disabled={!fields.paper_id}
                                            onClick={() =>
                                                setSourceNotice(
                                                    'Màn xem trước nội dung đề chưa được nối.',
                                                )
                                            }
                                        >
                                            <Eye aria-hidden="true" />
                                            Xem trước
                                        </button>
                                        <button
                                            className="exam-button"
                                            type="button"
                                            onClick={openPicker}
                                        >
                                            <ArrowLeftRight aria-hidden="true" />
                                            Đổi đề
                                        </button>
                                    </div>
                                </div>
                            </div>
                            <div
                                className="exam-fields"
                                data-source-panel="manual"
                                hidden={source !== 'manual'}
                            >
                                <label>
                                    Tên đề mới
                                    <input
                                        name="manualPaperTitle"
                                        maxLength={100}
                                        placeholder="Dùng tên kỳ thi nếu để trống"
                                        readOnly
                                    />
                                </label>
                                <label>
                                    Số câu dự kiến
                                    <input
                                        name="manualQuestions"
                                        type="number"
                                        min={0}
                                        defaultValue={0}
                                        readOnly
                                    />
                                </label>
                                <p className="exam-wizard-selection">
                                    Tạo đề mới trong Kho đề &amp; câu hỏi.
                                </p>
                            </div>
                            {sourceNotice && (
                                <p className="exam-wizard-selection" role="status">
                                    {sourceNotice}
                                </p>
                            )}
                        </fieldset>
                    </section>
                    <TeacherExamAudience value={fields.audience} onChange={(audience) => edit('audience', audience)} />
                </div>
                <div className="exam-create-sections">
                    <section
                        className="exam-card exam-fields exam-wizard-config"
                        aria-labelledby="exam-config-title"
                        aria-describedby="exam-config-draft-note"
                    >
                        <header className="exam-card-head">
                            <h2 id="exam-config-title">
                                <Settings aria-hidden="true" />
                                Cấu hình kỳ thi
                            </h2>
                        </header>
                        <p id="exam-config-draft-note" className="sr-only">
                            Các tùy chọn này chưa chỉnh được trong bản nháp.
                        </p>
                        <div>
                            <label className="exam-switch-row">
                                Tự động nộp khi hết giờ{' '}
                                <input
                                    className="exam-switch"
                                    type="checkbox"
                                    role="switch"
                                    name="autoSubmit"
                                    disabled
                                    defaultChecked
                                />
                            </label>
                            <label className="exam-switch-row">
                                Cho phép vào trước 10 phút{' '}
                                <input
                                    className="exam-switch"
                                    type="checkbox"
                                    role="switch"
                                    name="earlyEntry"
                                    disabled
                                    defaultChecked
                                />
                            </label>
                            <label className="exam-switch-row">
                                Hiển thị kết quả sau khi kết thúc{' '}
                                <input
                                    className="exam-switch"
                                    type="checkbox"
                                    role="switch"
                                    name="showResults"
                                    disabled
                                    defaultChecked
                                />
                            </label>
                        </div>
                        <label className="exam-library-saving">
                            <input type="checkbox" name="keepInLibrary" defaultChecked disabled />
                            Lưu đề vào Kho đề &amp; câu hỏi sau khi kỳ thi kết thúc
                        </label>
                    </section>
                    <TeacherExamSchedule fields={fields} edit={edit} />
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
                    {problems.length > 0 && (
                        <div id="exam-publish-problems" className="exam-wizard-error" role="alert" tabIndex={-1}>
                            Chưa tạo được kỳ thi:
                            <ul>
                                {problems.map((problem) => (
                                    <li key={problem}>{problem}</li>
                                ))}
                            </ul>
                        </div>
                    )}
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
                    Hủy
                </Link>
                <button className="exam-button exam-primary" type="submit" disabled={publishing}>
                    <CalendarPlus aria-hidden="true" />
                    Tạo kỳ thi
                </button>
            </footer>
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
                            edit('paper_id', paperToPick)
                            setSourceNotice('')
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
