import { useAuthProfile } from '../../../../auth/guards/AuthGuard'
import Link from 'next/link'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { CalendarPlus, CircleAlert, FileText, Layers, Upload } from 'lucide-react'
import { examKindLabels, type ExamKind } from '../../../../../components/exams/examKind'
import { examPublishProblems } from '../../drafts/services/draftService'
import type { useExamDraft } from '../../drafts/useExamDraft'
import type { AttachedExamPaper } from '../../imports/review/services/reviewPaperService'
import type { UploadedExamSource } from '../../imports/services/sourceFileService'
import { TeacherExamAudience } from './TeacherExamAudience'
import { TeacherExamConfig } from './TeacherExamConfig'
import { practiceDefaults, type BankLabels } from '../../exam_bank/services/examBankService'
import { TeacherExamPaperPicker, usePaperChoices } from './TeacherExamPaperPicker'
import { TeacherExamSaveStatus } from './TeacherExamSaveStatus'
import { TeacherExamSchedule } from './TeacherExamSchedule'
import { TeacherExamSourceUpload } from './TeacherExamSourceUpload'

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

/** Form tạo kỳ thi: thông tin, nguồn đề, đối tượng, lịch, cấu hình; kiểm điều kiện rồi phát hành. */
export function TeacherExamWizard({ draft, attachedPaper, onDiscard, onReview, confirmDiscardReview, onSourceChange, onPublished }: {
    draft: ReturnType<typeof useExamDraft>
    attachedPaper: AttachedExamPaper | null
    onDiscard: () => Promise<void>
    onReview: (file: File, source: UploadedExamSource) => void
    confirmDiscardReview: () => Promise<boolean>
    onSourceChange: (sourceFileId: number | null, paperId?: number | null, labels?: BankLabels | null) => void
    onPublished: (id: number) => void
}) {
    const assistant = useAuthProfile()?.role === 'teaching_assistant'
    const { fields, status, message, invalidField, hasDraft, edit, editFields, flush, publish } = draft
    const restrictedHomework = assistant && fields.kind === 'homework'
    const [source, setSource] = useState<(typeof sourceOptions)[number]['value']>(
        fields.paper_id && !fields.source_file_id ? 'library' : 'upload',
    )
    const uploadedPaper = fields.source_file_id !== null && attachedPaper?.sourceFileId === fields.source_file_id
        ? attachedPaper : null
    const selectedPaperId = source === 'upload' ? uploadedPaper?.id ?? null : fields.source_file_id === null ? fields.paper_id : null
    const papers = usePaperChoices()
    const labelsFor = (id: number | null) => Array.isArray(papers) ? papers.find(item => item.paper_id === id)?.labels : undefined
    const readiness = examPublishProblems({ ...fields, paper_id: selectedPaperId }, { missingAnswers: uploadedPaper?.missing })
    const [publishing, setPublishing] = useState(false)
    // Công tắc xem cả trang lưu cùng nháp. Chỉ hiện với đề Word vừa tải và đã tắt đảo câu.
    const pageViewEligible = source === 'upload' && fields.shuffle_questions === false && uploadedPaper?.isWord === true
    const [problems, setProblems] = useState<{ message: string; openReview?: boolean }[]>([])
    const problemsDialog = useRef<HTMLDialogElement>(null)
    const openSourceReview = useRef<() => Promise<void>>(null)
    const description = fields.description ?? ''

    useEffect(() => {
        const dialog = problemsDialog.current
        if (problems.length > 0 && dialog && !dialog.open) dialog.showModal()
    }, [problems])

    function openReviewFromProblems() {
        problemsDialog.current?.close()
        setSource('upload')
        void openSourceReview.current?.()
    }

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (publishing || restrictedHomework) return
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
        <form id="exam-event-form" className="exam-wizard-form" noValidate onSubmit={(event) => void submit(event)}
            inert={status === 'deleting' || publishing}>
            <div className="exam-wizard-layout" data-kind={fields.kind}>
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
                            <span>Tên kỳ thi <span className="exam-required" aria-hidden="true">*</span></span>
                            <input name="title" required maxLength={100} placeholder="Ví dụ: Kiểm tra chương Đạo hàm – Khối 12"
                                value={fields.title ?? ''} onChange={(event) => edit('title', event.target.value)} />
                        </label>
                        <label>
                            <span>Loại bài</span>
                            <select value={fields.kind} onChange={event => {
                                const kind = event.target.value as ExamKind
                                editFields({ kind, homework_week: null,
                                    ...practiceDefaults(kind === 'practice' && source === 'library' ? labelsFor(selectedPaperId) : null),
                                    homework_mode: kind === 'homework' ? 'next_lesson' : null, opens_at: null, closes_at: null, early_entry: false,
                                    audience: kind === 'homework' || fields.kind === 'homework' ? null : fields.audience })
                            }}>
                                {Object.entries(examKindLabels).map(([value, label]) => <option key={value} value={value} disabled={assistant && value === 'homework'}>{label}</option>)}
                            </select>
                            {restrictedHomework && <span role="alert">Chỉ giáo viên được giao bài tập toàn khối. Hãy chọn loại bài khác.</span>}
                        </label>
                        <div className="exam-wizard-desc">
                            <label htmlFor="exam-event-description">Mô tả (tùy chọn)</label>
                            <textarea id="exam-event-description" name="description" rows={2} maxLength={200}
                                placeholder="Nhập nội dung, phạm vi kiến thức hoặc lưu ý cho học sinh…"
                                value={description} onChange={(event) => edit('description', event.target.value)} />
                            <output id="exam-event-description-count" htmlFor="exam-event-description">{description.length} / 200</output>
                        </div>
                        <fieldset className="exam-source-fieldset">
                            <legend>Nguồn đề thi <span className="exam-required" aria-hidden="true">*</span></legend>
                            <div className="exam-source-options">
                                {sourceOptions.map(({ value, label, Icon }) => (
                                    <label key={value}>
                                        <input type="radio" name="source" value={value} checked={source === value} onChange={() => setSource(value)} />
                                        <Icon aria-hidden="true" />
                                        {label}
                                    </label>
                                ))}
                            </div>
                            <div className="exam-upload-panel" data-source-panel="upload" hidden={source !== 'upload'}>
                                <TeacherExamSourceUpload attachedPaper={uploadedPaper} sourceFileId={fields.source_file_id} onReview={onReview}
                                    openReviewRef={openSourceReview} confirmDiscardReview={confirmDiscardReview} onSourceChange={onSourceChange} />
                            </div>
                            <div data-source-panel="library" hidden={source !== 'library'}>
                                <TeacherExamPaperPicker papers={papers} paperId={fields.source_file_id === null ? fields.paper_id : null} attachedTitle={fields.source_file_id === null ? attachedPaper?.title : undefined}
                                    invalidMessage={invalidField === 'paper_id' ? message : null} confirmDiscardReview={confirmDiscardReview}
                                    onPick={(paperId) => onSourceChange(null, paperId, labelsFor(paperId))} />
                            </div>
                        </fieldset>
                    </section>
                    <TeacherExamAudience homework={fields.kind === 'homework'} value={fields.audience} onChange={(audience) => edit('audience', audience)}
                        sectionAlert={readiness.audience.length > 0 && sectionAlert} />
                </div>
                <div className="exam-create-sections">
                    <TeacherExamSchedule editFields={editFields} fields={fields} edit={edit} sectionAlert={readiness.schedule.length > 0 && sectionAlert} />
                    <TeacherExamConfig fields={fields} onChange={edit}
                        // Bật lại đảo câu thì không thể xem cả trang (chữ A–D trên trang không khớp nữa): tắt luôn.
                        onShuffleChange={value => editFields(value ? { shuffle_questions: true, page_view: false } : { shuffle_questions: false })}
                        pageView={pageViewEligible ? fields.page_view : undefined}
                        onPageViewChange={value => edit('page_view', value)} />
                </div>
            </div>
            <footer className="exam-wizard-footer">
                <TeacherExamSaveStatus draft={draft} publishing={publishing} />
                {hasDraft && <button className="exam-button exam-draft-delete" type="button" onClick={() => void onDiscard()}>Xóa bản nháp</button>}
                <Link className="exam-button" href="/teacher-exams" onClick={() => void flush()}>Quay lại</Link>
                <button className="exam-button exam-primary" type="submit" disabled={publishing || restrictedHomework}>
                    <CalendarPlus aria-hidden="true" />
                    {fields.kind === 'practice' ? 'Đăng đề tự luyện' : fields.kind === 'homework' ? 'Giao bài tập' : 'Tạo kỳ thi'}
                </button>
            </footer>
            <dialog className="exam-card exam-publish-dialog" ref={problemsDialog} aria-labelledby="exam-publish-title"
                aria-describedby="exam-publish-problems" onClose={() => setProblems([])}>
                <header className="exam-card-head">
                    <h1 id="exam-publish-title"><CircleAlert aria-hidden="true" />Chưa tạo được kỳ thi</h1>
                </header>
                <ul id="exam-publish-problems" className="exam-publish-problems">
                    {problems.map(({ message, openReview }) => (
                        <li key={message}>
                            {openReview ? (
                                <button className="exam-publish-review-action" type="button" onClick={openReviewFromProblems}>{message}</button>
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
        </form>
    )
}
