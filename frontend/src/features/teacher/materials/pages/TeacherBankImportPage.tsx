"use client"

import { confirmDialog } from '../../../../components/confirmDialog'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { useConfirmLeave } from '../../exams/create_exam/pages/useConfirmLeave'
import { TeacherExamSourceUpload } from '../../exams/create_exam/components/TeacherExamSourceUpload'
import { TeacherDocxReview } from '../../exams/imports/review/docx/components/TeacherDocxReview'
import { TeacherPdfReview } from '../../exams/imports/review/pdf/components/TeacherPdfReview'
import type { ExamSourceInfo } from '../../exams/imports/services/sourceFileService'
import type { AttachedExamPaper } from '../../exams/imports/review/services/reviewPaperService'
import '../../exams/TeacherExamForm.css'
import '../../exams/imports/review/components/TeacherExamReview.css'
import '../../exams/create_exam/pages/TeacherCreateExamPage.css'

const discardMessage = 'Bỏ các thay đổi chưa lưu trong màn duyệt đề?'
const bankUrl = '/teacher-materials?tab=papers'

export function TeacherBankImportPage() {
    const router = useRouter()
    const [sourceId, setSourceId] = useState<number | null>(null)
    const [review, setReview] = useState<{ file: File; source: ExamSourceInfo; url: string }>()
    const [open, setOpen] = useState(false)
    const [dirty, setDirty] = useState(false)
    const [notice, setNotice] = useState('')
    const openReview = useRef<() => Promise<void>>(null)
    const url = review?.url
    useConfirmLeave(dirty, discardMessage)

    useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])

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
        <main className="teacher-reference-main" data-exam-review={open ? '' : undefined}>
            <div id="teacher-exams-view">
                <div className="exam-wizard" hidden={open}>
                    <section className="exam-card">
                        <header className="exam-card-head"><h1>Tải đề vào Kho đề thi</h1></header>
                        <TeacherExamSourceUpload attachedPaper={null} sourceFileId={sourceId}
                            onReview={startReview} openReviewRef={openReview} confirmDiscardReview={confirmDiscard}
                            onSourceChange={id => {
                                setSourceId(id)
                                setReview(undefined)
                                setDirty(false)
                                setNotice('')
                            }} />
                        <Link className="exam-button" href={bankUrl}>Về Kho đề thi</Link>
                    </section>
                </div>
                {review && <div hidden={!open} onChange={() => setDirty(true)}>
                    {notice && <p role="status">{notice}</p>}
                    {review.source.kind === 'docx' ? (
                        <TeacherDocxReview bankOnly key={review.url} url={review.url} file={review.file}
                            filename={review.file.name} sourceFileId={review.source.source_file_id}
                            savedPaperId={null} open={open} onBack={() => setOpen(false)}
                            onUsePaper={saveComplete} shuffleQuestions={false} />
                    ) : (
                        <TeacherPdfReview bankOnly key={review.url} pdfUrl={review.url} filename={review.file.name}
                            sourceFileId={review.source.source_file_id} savedPaperId={null} open={open}
                            onBack={() => setOpen(false)} onUsePaper={saveComplete} />
                    )}
                </div>}
            </div>
        </main>
    )
}
