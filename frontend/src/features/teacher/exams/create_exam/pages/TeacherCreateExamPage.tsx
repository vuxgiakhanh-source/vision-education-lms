'use client'

import { confirmDialog } from '../../../../../components/confirmDialog'
import Link from 'next/link'
import { TeacherClassificationPrompt } from '../../../materials/components/TeacherClassificationPrompt'
import { practiceDefaults, type BankLabels } from '../../exam_bank/services/examBankService'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { MonitorCheck } from 'lucide-react'
import { useAuthProfile } from '../../../../auth/guards/AuthGuard'
import { useExamDraft } from '../../drafts/useExamDraft'
import { TeacherDocxReview } from '../../imports/review/docx/components/TeacherDocxReview'
import { TeacherPdfReview } from '../../imports/review/pdf/components/TeacherPdfReview'
import { getAttachedExamPaper, type AttachedExamPaper } from '../../imports/review/services/reviewPaperService'
import type { UploadedExamSource } from '../../../../../components/exams/examSourceService'
import { TeacherExamShuffleDialog } from '../components/TeacherExamShuffleDialog'
import { TeacherExamWizard } from '../components/TeacherExamWizard'
import { useConfirmLeave } from './useConfirmLeave'
import examForm from '../../../../../components/exams/examFormClasses'
import examReview from '../../../../../components/exams/examReviewClasses'
import examCreate from './teacherCreateExamClasses'
import { teacherReferenceMain } from '../../../../../components/layout/teacher/teacherShellClasses'

type Props = { examId: number | null; draftKey: string | null; start: boolean }

const leaveReviewMessage = 'Đáp án đã nhập ở màn duyệt đề chưa được lưu và sẽ mất. Vẫn tiếp tục?'

export function TeacherCreateExamPage(props: Props) {
    const profile = useAuthProfile()
    if (!profile) return null
    return <TeacherExamDraftEditor key={`${props.examId ?? ''}:${props.draftKey ?? ''}`} {...props} teacherId={profile.id} />
}

/** Màn tạo kỳ thi: form nháp tự lưu, và màn duyệt đề Word/PDF mở đè lên form khi cô bấm "Xem & duyệt đề". */
function TeacherExamDraftEditor({ teacherId, examId, draftKey, start }: Props & { teacherId: number }) {
    const router = useRouter()
    const draft = useExamDraft(teacherId, examId, draftKey, start)
    const { status, flush } = draft
    const [review, setReview] = useState<{ file: File; url: string; source: UploadedExamSource } | null>(null)
    const [reviewOpen, setReviewOpen] = useState(false)
    // Màn duyệt có đáp án chưa lưu thành đề: hỏi lại trước khi rời trang hoặc đổi nguồn đề.
    const [reviewDirty, setReviewDirty] = useState(false)
    const [attachedPaper, setAttachedPaper] = useState<AttachedExamPaper | null>(null)
    // Đề Word mà kỳ thi chưa chọn đảo câu: hỏi trước, chọn xong mới mở màn duyệt.
    const [askShuffle, setAskShuffle] = useState<{ file: File; source: UploadedExamSource } | null>(null)
    const reviewUrl = review?.url
    const { paper_id: paperId, source_file_id: sourceFileId } = draft.fields
    const reviewingCurrentSource = reviewOpen && review?.source.source_file_id === sourceFileId
    useConfirmLeave(reviewDirty, leaveReviewMessage)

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

    async function confirmDiscardReview() {
        return !reviewDirty || await confirmDialog(leaveReviewMessage)
    }

    function changeSource(nextSourceFileId: number | null, nextPaperId?: number | null, labels?: BankLabels | null) {
        if (nextPaperId === undefined && nextSourceFileId === sourceFileId) return
        setReview(null)
        setReviewOpen(false)
        setReviewDirty(false)
        // Xác nhận "tệp không có đáp án" gắn với tệp cũ: đổi tệp thì cô phải xác nhận lại.
        draft.editFields({
            paper_id: nextPaperId ?? null, source_file_id: nextSourceFileId, page_view: false,
            ...(draft.fields.kind === 'practice' && nextPaperId !== draft.fields.paper_id && (labels || draft.fields.paper_id && !sourceFileId)
                ? practiceDefaults(labels) : {}),
        })
        void flush()
    }

    function requestReview(file: File, source: UploadedExamSource) {
        if (source.kind === 'docx' && draft.fields.shuffle_questions === null) setAskShuffle({ file, source })
        else openReview(file, source)
    }

    function chooseShuffle(shuffle: boolean) {
        const pending = askShuffle
        setAskShuffle(null)
        draft.edit('shuffle_questions', shuffle)
        void flush()
        if (pending) openReview(pending.file, pending.source)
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
        <main className={[teacherReferenceMain, examReview.layout].join(' ')} data-exam-review={reviewingCurrentSource ? '' : undefined}>
            <div id="teacher-exams-view" className={[examForm.form, examCreate.create, examReview.review].join(' ')}>
                <TeacherExamShuffleDialog open={askShuffle !== null} onChoose={chooseShuffle} onCancel={() => setAskShuffle(null)} />
                <div className="exam-wizard" id="exam-wizard" hidden={reviewingCurrentSource}>
                    <header className="teacher-page-heading detail-id">
                        <nav className="detail-path" aria-label="Vị trí trong Phòng thi ảo">
                            <ol>
                                <li>
                                    <Link className="teacher-page-title" href="/teacher-exams" onClick={() => void flush()}>
                                        <span className="teacher-page-icon"><MonitorCheck aria-hidden="true" /></span>
                                        Phòng thi ảo
                                    </Link>
                                </li>
                                <li aria-current="page">
                                    <span className="detail-separator" aria-hidden="true" />
                                    <h1 id="exam-event-dialog-title" tabIndex={-1}>Tạo kỳ thi</h1>
                                </li>
                            </ol>
                        </nav>
                        <div className="ms-auto">
                            <TeacherClassificationPrompt />
                        </div>
                    </header>
                    {status === 'loading' ? (
                        <p role="status">Đang mở bản nháp…</p>
                    ) : status === 'gone' || status === 'loadFailed' ? (
                        <p role="alert">
                            {status === 'gone' ? 'Kỳ thi nháp này không còn trong danh sách.' : 'Chưa mở được kỳ thi nháp. Hãy tải lại trang.'}
                        </p>
                    ) : (
                        <TeacherExamWizard
                            draft={draft}
                            attachedPaper={attachedPaper?.id === draft.fields.paper_id ? attachedPaper : null}
                            onReview={requestReview}
                            confirmDiscardReview={confirmDiscardReview}
                            onSourceChange={changeSource}
                            onPublished={(id) => {
                                setReviewDirty(false)
                                router.replace(`/teacher-exams?created=${id}`)
                            }}
                            onDiscard={async () => {
                                if (await confirmDialog('Xóa bản nháp này?') && (await draft.discard())) router.replace('/teacher-exams')
                            }}
                        />
                    )}
                </div>
                {review && review.source.source_file_id === sourceFileId && (
                    // onChange nổi bọt từ mọi ô nhập của màn duyệt (kể cả phiếu đáp án không điều khiển).
                    <div hidden={!reviewingCurrentSource} onChange={() => setReviewDirty(true)}>
                        {review.source.kind === 'docx' ? (
                            <TeacherDocxReview key={review.url} url={review.url} file={review.file} filename={review.file.name}
                                savedPaperId={paperId} sourceFileId={review.source.source_file_id} open={reviewOpen} onBack={closeReview} onUsePaper={usePaper}
                                shuffleQuestions={draft.fields.shuffle_questions} />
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
