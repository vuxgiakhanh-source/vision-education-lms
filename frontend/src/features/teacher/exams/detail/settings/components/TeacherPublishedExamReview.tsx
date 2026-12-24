import { RetryButton } from '../../../../../../components/RetryButton'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { getExamSource, getExamSourceFile, type ExamSourceInfo } from '../../../../../../components/exams/examSourceService'
import { AnswerFields, readAnswer } from '../../../imports/review/components/TeacherAnswerFields'
import { TeacherAnswerConfirmation } from '../../../imports/review/components/TeacherAnswerConfirmation'
import { useReviewSave } from '../../../imports/review/useReviewSave'
import { getExamAnswers, type ExamAnswers } from '../../../imports/review/services/reviewPaperService'
import { TeacherPdfReview } from '../../../imports/review/pdf/components/TeacherPdfReview'
import { TeacherDocxReview } from '../../../imports/review/docx/components/TeacherDocxReview'
import examForm from '../../../../../../components/exams/examFormClasses'
import examReview from '../../../../../../components/exams/examReviewClasses'
import { teacherReferenceMain } from '../../../../../../components/layout/teacher/teacherShellClasses'

type ReviewSource = { answers: ExamAnswers; source: ExamSourceInfo; file: File; url: string }

export function TeacherPublishedExamReview({ examId, paperId }: { examId: number; paperId: number }) {
    const router = useRouter()
    const settingsUrl = `/teacher-exams/${examId}?tab=settings`
    const [review, setReview] = useState<ReviewSource | ExamAnswers | 'error' | null>(null)
    const [attempt, setAttempt] = useState(0)

    useEffect(() => {
        const controller = new AbortController()
        const { signal } = controller
        let url: string | undefined
        async function load() {
            const paper = await getExamAnswers(examId, signal)
            if (signal.aborted) return
            if (paper.paper_id !== paperId) throw Error()
            if (paper.source_file_id === null) {
                setReview(paper)
                return
            }
            const source = await getExamSource(paper.source_file_id, signal)
            const file = await getExamSourceFile(source, signal)
            if (signal.aborted) return
            url = URL.createObjectURL(source.kind === 'pdf' ? file.slice(0, file.size, 'application/pdf') : file)
            setReview({ answers: paper, source, file, url })
        }
        void load().catch(() => { if (!signal.aborted) setReview('error') })
        return () => {
            controller.abort()
            if (url) URL.revokeObjectURL(url)
        }
    }, [examId, paperId, attempt])

    if (!review || typeof review === 'string') {
        return (
            <main className={teacherReferenceMain}>
                <Link href={settingsUrl} replace>Quay lại Cài đặt kỳ thi</Link>
                {review === null ? <p role="status">Đang mở đề đã chốt…</p>
                        : <p><span role="alert">Chưa tải được đề đã chốt.</span>{' '}
                            <RetryButton onClick={() => {
                                setReview(null)
                                setAttempt(value => value + 1)
                            }} /></p>}
            </main>
        )
    }

    if ('exam_id' in review) return <StructuredAnswers paper={review} settingsUrl={settingsUrl} />

    const props = {
        examAnswers: review.answers,
        filename: review.file.name,
        sourceFileId: review.source.source_file_id,
        savedPaperId: paperId,
        open: true,
        onBack: () => router.replace(settingsUrl),
    }
    return (
        <main className={[teacherReferenceMain, examReview.layout].join(' ')} data-exam-review="">
            <div id="teacher-exams-view" className={[examForm.form, examReview.review].join(' ')}>
                {review.source.kind === 'pdf' ? <TeacherPdfReview {...props} pdfUrl={review.url} />
                    : <TeacherDocxReview key={paperId} {...props} file={review.file} url={review.url} />}
            </div>
        </main>
    )
}

function StructuredAnswers({ paper, settingsUrl }: { paper: ExamAnswers; settingsUrl: string }) {
    const { savePublishedAnswers, confirmation, saving, saveError, savedMessage, errorMessage } = useReviewSave(false, paper.exam_id, paper)
    return <main className={teacherReferenceMain}>
        <form className="mx-auto max-w-3xl rounded-2xl border border-blue-100 bg-white p-4 text-[#142d52]" onSubmit={event => {
            event.preventDefault()
            const fields = new FormData(event.currentTarget)
            void savePublishedAnswers(current => Object.fromEntries(current.sections.flatMap(section =>
                section.questions.map(q => [q.id, readAnswer(fields, q)]))))
        }}>
            <Link className="text-sm text-[#205796]" href={settingsUrl} replace>Quay lại Cài đặt kỳ thi</Link>
            <h2 className="my-4 text-xl font-bold">Sửa đáp án · {paper.exam_title}</h2>
            {paper.sections.map((section, index) => <fieldset key={index} className="mb-3">
                <legend className="font-semibold">{section.title || 'Phần ' + (index + 1)}</legend>
                {section.questions.map(q => <div key={q.id} className="my-2 flex items-center gap-3 rounded-xl bg-[#f3f7fc] p-3 text-sm [&_label]:grid [&_label]:gap-1 [&_select]:rounded-lg [&_select]:border [&_select]:border-blue-200 [&_select]:bg-white [&_select]:p-2 [&_textarea]:max-w-full [&_textarea]:bg-white">
                    <strong className="shrink-0">Câu {q.number}</strong>
                    <div className="min-w-0 grow"><AnswerFields question={q} answer={paper.answers[q.id]} /></div>
                </div>)}
            </fieldset>)}
            <footer className="sticky bottom-0 flex flex-wrap items-center justify-between gap-2 border-t border-blue-100 bg-white py-3">
                {saveError ? <p ref={errorMessage} tabIndex={-1} role="alert" className="text-red-700">{saveError}</p>
                    : <p role="status" className="text-sm">{savedMessage || 'Chỉ chấm lại các bài đã nộp trong kỳ thi này.'}</p>}
                <button className="rounded-xl bg-[#235e9f] px-4 py-3 text-sm font-bold text-white" disabled={saving}>Lưu thay đổi</button>
            </footer>
            {confirmation && <TeacherAnswerConfirmation {...confirmation} />}
        </form>
    </main>
}
