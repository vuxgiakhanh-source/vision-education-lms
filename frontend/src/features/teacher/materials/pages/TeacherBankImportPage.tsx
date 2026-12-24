"use client"

import { confirmDialog } from '../../../../components/confirmDialog'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { useConfirmLeave } from '../../exams/create_exam/pages/useConfirmLeave'
import { TeacherExamSourceUpload } from '../../exams/create_exam/components/TeacherExamSourceUpload'
import { TeacherDocxReview } from '../../exams/imports/review/docx/components/TeacherDocxReview'
import { TeacherPdfReview } from '../../exams/imports/review/pdf/components/TeacherPdfReview'
import { getExamSource, getExamSourceFile, type ExamSourceInfo } from '../../exams/imports/services/sourceFileService'
import { previewBankPaper } from '../../exams/exam_bank/services/examBankService'
import type { AttachedExamPaper } from '../../exams/imports/review/services/reviewPaperService'
import examForm from '../../exams/teacherExamFormClasses'
import examReview from '../../exams/imports/review/components/teacherExamReviewClasses'
import examCreate from '../../exams/create_exam/pages/teacherCreateExamClasses'
import { teacherReferenceMain } from '../../../../components/layout/teacher/teacherShellClasses'

const discardMessage = 'Bỏ các thay đổi chưa lưu trong màn duyệt đề?'
const bankUrl = '/teacher-materials?tab=papers'

export function TeacherBankImportPage() {
    const router = useRouter()
    const [sourceId, setSourceId] = useState<number | null>(null)
    const [review, setReview] = useState<{ file: File; source: ExamSourceInfo; url: string }>()
    const [open, setOpen] = useState(false)
    const [dirty, setDirty] = useState(false)
    const [notice, setNotice] = useState('')
    // Lát 2.4: sửa câu của đề trong Kho. Lưu tạo đề mới, đề cũ và kỳ thi đã giao giữ nguyên.
    const [editing, setEditing] = useState<number | null>(null)
    const [loadError, setLoadError] = useState('')
    const openReview = useRef<() => Promise<void>>(null)
    const url = review?.url
    useConfirmLeave(dirty, discardMessage)

    useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])

    useEffect(() => {
        const id = Number(new URLSearchParams(window.location.search).get('paper'))
        if (!Number.isInteger(id) || id <= 0) return
        const controller = new AbortController()
        const { signal } = controller
        previewBankPaper(id, signal)
            .then(async ({ data }) => {
                if (!data.source_file_id) throw Error('Đề này không có tệp gốc để sửa câu.')
                const source = await getExamSource(data.source_file_id, signal)
                const file = await getExamSourceFile(source, signal)
                if (signal.aborted) return
                const content = source.kind === 'pdf' ? file.slice(0, file.size, 'application/pdf') : file
                setSourceId(source.source_file_id)
                setEditing(id)
                setReview({ file, source, url: URL.createObjectURL(content) })
                setOpen(true)
            })
            .catch((error: unknown) => {
                if (!signal.aborted) setLoadError(error instanceof Error && !('isAxiosError' in error)
                    ? error.message : 'Chưa mở được đề. Hãy quay lại Kho đề và thử lại.')
            })
        return () => controller.abort()
    }, [])

    async function confirmDiscard() {
        return !dirty || await confirmDialog(discardMessage)
    }

    function startReview(file: File, source: ExamSourceInfo) {
        if (review?.file !== file) {
            const content = source.kind === 'pdf' ? file.slice(0, file.size, 'application/pdf') : file
            setReview({ file, source, url: URL.createObjectURL(content) })
        }
        setOpen(true)
    }

    function saveComplete(paper: AttachedExamPaper, otherEdits: boolean) {
        setDirty(otherEdits)
        if (otherEdits) {
            setNotice(`Đã lưu “${paper.title}” vào kho. Tệp Word còn đề khác có thay đổi chưa lưu.`)
        } else {
            router.replace(bankUrl)
        }
    }

    return (
        <main className={[teacherReferenceMain, examReview.layout].join(' ')} data-exam-review={open ? '' : undefined}>
            <div id="teacher-exams-view" className={[examForm.form, examCreate.create, examReview.review].join(' ')}>
                <div className="exam-wizard" hidden={open}>
                    <section className="exam-card">
                        <header className="exam-card-head"><h1 className="text-lg font-bold text-[#091831]">{editing ? 'Sửa câu trong đề' : 'Tải đề vào Kho đề thi'}</h1></header>
                        {editing && <p>Lưu sẽ tạo đề mới trong Kho. Đề cũ và các kỳ thi, bài tập đã giao giữ nguyên.</p>}
                        {loadError && <p role="alert">{loadError}</p>}
                        <TeacherExamSourceUpload attachedPaper={null} sourceFileId={sourceId}
                            onReview={startReview} openReviewRef={openReview} confirmDiscardReview={confirmDiscard}
                            onSourceChange={id => {
                                setSourceId(id)
                                setReview(undefined)
                                setDirty(false)
                                setNotice('')
                            }} />
                        <Link className="exam-button mt-3" href={bankUrl}>Về Kho đề thi</Link>
                    </section>
                </div>
                {review && <div hidden={!open} onChange={() => setDirty(true)}>
                    {notice && <p role="status">{notice}</p>}
                    {editing && <p role="status">Đang sửa câu của đề. Bấm lưu để tạo đề mới trong Kho, đề cũ giữ nguyên.</p>}
                    {review.source.kind === 'docx' ? (
                        <TeacherDocxReview bankOnly key={review.url} url={review.url} file={review.file}
                            filename={review.file.name} sourceFileId={review.source.source_file_id}
                            savedPaperId={editing} open={open} onBack={() => setOpen(false)}
                            onUsePaper={saveComplete} shuffleQuestions={false} />
                    ) : (
                        <TeacherPdfReview bankOnly key={review.url} pdfUrl={review.url} filename={review.file.name}
                            sourceFileId={review.source.source_file_id} savedPaperId={editing} open={open}
                            onBack={() => setOpen(false)} onUsePaper={saveComplete} />
                    )}
                </div>}
            </div>
        </main>
    )
}
