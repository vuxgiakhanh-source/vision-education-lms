import { confirmDialog } from '../../../../../../components/confirmDialog'
import { useEffect, useState } from 'react'
import { loadPdfReview, type PdfQuestionKind, type PdfReviewResult } from '../../../../../../components/exams/examSourceService'
import type { PdfQuestionDraft } from './components/TeacherPdfQuestionCard'
import { withMissingQuestions, type WorksheetPart } from './pdfWorksheetParts'

export type ReviewablePdfKind = Exclude<PdfQuestionKind, 'unknown'>

/**
 * Tab "Duyệt câu": kết quả bộ đọc PDF, câu đang xem, loại câu cô chọn cho phần chưa nhận diện và đáp án nháp từng câu.
 * Cũng dựng gợi ý phiếu trả lời từ những gì cô đã duyệt.
 */
export function usePdfQuestionReview(sourceFileId: number, published: boolean) {
    const [result, setResult] = useState<PdfReviewResult | 'failed' | null>(null)
    const [attempt, setAttempt] = useState(0)
    const [sectionIndex, setSectionIndex] = useState(0)
    const [questionIndex, setQuestionIndex] = useState(0)
    const [sectionKindOverrides, setSectionKindOverrides] = useState<Partial<Record<string, ReviewablePdfKind>>>({})
    const [drafts, setDrafts] = useState<Record<string, PdfQuestionDraft>>({})
    const [jump, setJump] = useState<{ page: number } | null>(null)

    const foundSections = result && result !== 'failed' ? result.sections : []
    // Mọi phần có câu của mọi đề trong tệp; bộ đọc ghi phần thuộc đề nào (exam), ô chọn phần gom theo đề.
    const sections = foundSections.filter((item) => item.questions.length > 0)
    const section = sections[sectionIndex]
    const originalQuestion = section?.questions[questionIndex]
    const sectionKey = String(sectionIndex)
    const currentExam = section?.exam ?? 1
    const detectedExams = [...new Set(sections.map(item => item.exam ?? 1))]
    const scanFlag = result && result !== 'failed'
        ? result.flags.find((flag) => flag.code === 'no_text_layer' || flag.code === 'mostly_scanned')
        : undefined
    const kindOverride = sectionKindOverrides[sectionKey]
    const question = originalQuestion && kindOverride ? { ...originalQuestion, kind: kindOverride } : originalQuestion
    const nextSectionIndex = section?.questions[questionIndex + 1] ? sectionIndex : sectionIndex + 1
    const nextQuestionIndex = nextSectionIndex === sectionIndex ? questionIndex + 1 : 0
    const nextSection = sections[nextSectionIndex]
    const nextQuestion = question && nextSection && (nextSection.exam ?? 1) === currentExam
        ? nextSection.questions[nextQuestionIndex] : undefined
    const draftKey = `${sectionKey}:${questionIndex}`
    const sectionKind = (index: number) => sectionKindOverrides[String(index)] ?? sections[index].kind
    const partsFromExam = (exam: number) => sections.flatMap((item, index): WorksheetPart[] => {
        if ((item.exam ?? 1) !== exam) return []
        const kind = sectionKind(index)
        const { page, top } = item.questions[0]
        const filled = withMissingQuestions(item.questions.map(question => question.number))
        return [{
            id: -index - 1,
            kind: kind === 'unknown' ? undefined : kind,
            count: filled.numbers.length,
            numbers: filled.numbers,
            missing: filled.missing.length ? filled.missing : undefined,
            source: { page, top },
            answers: filled.sources.map(questionIndex => questionIndex === null ? [] : drafts[`${index}:${questionIndex}`]?.answers ?? []),
        }]
    })

    useEffect(() => {
        if (published) return
        const controller = new AbortController()
        void loadPdfReview(sourceFileId, controller.signal).then(
            (value) => { if (!controller.signal.aborted) setResult(value) },
            () => { if (!controller.signal.aborted) setResult('failed') },
        )
        return () => controller.abort()
    }, [attempt, published, sourceFileId])

    function selectSection(index: number) {
        setSectionIndex(index)
        setQuestionIndex(0)
        setJump({ page: sections[index].questions[0].page })
    }

    function selectQuestion(index: number) {
        setQuestionIndex(index)
        setJump({ page: section.questions[index].page })
    }

    function goNext() {
        if (!nextQuestion) return
        setSectionIndex(nextSectionIndex)
        setQuestionIndex(nextQuestionIndex)
        setJump({ page: nextQuestion.page })
    }

    async function changeSectionKind(kind: ReviewablePdfKind, hasWorksheetAnswers = false) {
        const keyPrefix = `${sectionKey}:`
        const draftsInSection = Object.entries(drafts).filter(([key]) => key.startsWith(keyPrefix))
        if ((hasWorksheetAnswers || draftsInSection.some(([, draft]) => draft.answers.some((answer) => answer.trim())))
            && !await confirmDialog('Đổi loại câu sẽ xóa đáp án đã nhập ở phần này. Tiếp tục?')) return false

        setSectionKindOverrides((previous) => ({ ...previous, [sectionKey]: kind }))
        if (draftsInSection.length) {
            setDrafts((previous) => {
                const updated = { ...previous }
                for (const [key, draft] of draftsInSection) updated[key] = { ...draft, answers: [], checked: false }
                return updated
            })
        }
        return true
    }

    function setDraft(draft: PdfQuestionDraft) {
        setDrafts((previous) => ({ ...previous, [draftKey]: draft }))
    }

    function retry() {
        setResult(null)
        setAttempt((previous) => previous + 1)
    }

    return {
        result, foundSections, sections, section, sectionIndex, questionIndex, question, nextQuestion, kindOverride,
        currentExam, detectedExams, scanFlag, drafts, draftKey, jump, sectionKind, partsFromExam,
        selectSection, selectQuestion, goNext, changeSectionKind, setDraft, setJump, retry,
    }
}

export type PdfQuestionReview = ReturnType<typeof usePdfQuestionReview>
