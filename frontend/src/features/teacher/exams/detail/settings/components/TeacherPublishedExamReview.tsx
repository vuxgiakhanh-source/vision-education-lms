import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { getExamSource, getExamSourceFile, type ExamSourceInfo } from '../../../imports/services/sourceFileService'
import { getAttachedExamPaper } from '../../../imports/review/services/reviewPaperService'
import { TeacherPdfReview } from '../../../imports/review/pdf/components/TeacherPdfReview'
import { TeacherDocxReview } from '../../../imports/review/docx/components/TeacherDocxReview'
import '../../../TeacherExamForm.css'
import '../../../imports/review/components/TeacherExamReview.css'

type ReviewSource = { source: ExamSourceInfo; file: File; url: string }

export function TeacherPublishedExamReview({ examId, paperId }: { examId: number; paperId: number }) {
    const router = useRouter()
    const settingsUrl = `/teacher-exams/${examId}?tab=settings`
    const [review, setReview] = useState<ReviewSource | 'missing-source' | 'error' | null>(null)
    const [attempt, setAttempt] = useState(0)

    useEffect(() => {
        const controller = new AbortController()
        const { signal } = controller
        let url: string | undefined
        async function load() {
            const paper = await getAttachedExamPaper(paperId, signal)
            if (signal.aborted) return
            if (!paper) {
                setReview('missing-source')
                return
            }
            const source = await getExamSource(paper.sourceFileId, signal)
            const file = await getExamSourceFile(source, signal)
            if (signal.aborted) return
            url = URL.createObjectURL(source.kind === 'pdf' ? file.slice(0, file.size, 'application/pdf') : file)
            setReview({ source, file, url })
        }
        void load().catch(() => { if (!signal.aborted) setReview('error') })
        return () => {
            controller.abort()
            if (url) URL.revokeObjectURL(url)
        }
    }, [paperId, attempt])

    if (!review || typeof review === 'string') {
        return (
            <main className="teacher-reference-main">
                <Link href={settingsUrl} replace>Quay lại Cài đặt kỳ thi</Link>
                {review === null ? <p role="status">Đang mở đề đã chốt…</p>
                    : review === 'missing-source' ? <p role="alert">Đề đã chốt không có tệp PDF hoặc Word gốc.</p>
                        : <p><span role="alert">Chưa tải được đề đã chốt.</span>{' '}
                            <button type="button" onClick={() => {
                                setReview(null)
                                setAttempt(value => value + 1)
                            }}>Thử lại</button></p>}
            </main>
        )
    }

    const props = {
        filename: review.file.name,
        sourceFileId: review.source.source_file_id,
        savedPaperId: paperId,
        open: true,
        onBack: () => router.replace(settingsUrl),
    }
    return (
        <main className="teacher-reference-main" data-exam-review="">
            <div id="teacher-exams-view">
                {review.source.kind === 'pdf' ? <TeacherPdfReview {...props} pdfUrl={review.url} />
                    : <TeacherDocxReview key={paperId} {...props} file={review.file} url={review.url} />}
            </div>
        </main>
    )
}
