import { numberOccurrences } from '../../../../../lib/numberOccurrences'
import type { StartedExam, StudentAnswer, StudentQuestion } from '../types/studentExamRoomTypes'

export function studentExamQuestions(paper: StartedExam['paper']) {
    let position = 0
    const rows = paper.sections.flatMap((section, index) => {
        const usesPrintedNumbers = paper.page_view === true || (paper.kind === 'pdf' && section.questions.some(question => question.page != null))
        const occurrences = usesPrintedNumbers ? numberOccurrences(section.questions.map(question => question.number)) : []
        return section.questions.map((question, questionIndex) => {
            position += 1
            return {
                question, number: usesPrintedNumbers ? question.number : position,
                section, sectionIndex: index, usesPrintedNumbers, occurrence: occurrences[questionIndex],
            }
        })
    })
    const numberCounts = new Map<number, number>()
    for (const { number } of rows) numberCounts.set(number, (numberCounts.get(number) ?? 0) + 1)

    return rows.map(({ question, number, section, sectionIndex, usesPrintedNumbers, occurrence }) => {
        const duplicate = (numberCounts.get(number) ?? 0) > 1
        const sectionTitle = section.title || `Phần ${sectionIndex + 1}`
        const showSection = duplicate || (usesPrintedNumbers && paper.sections.length > 1)
        return {
            question,
            usesPrintedNumbers,
            label: `Câu ${number}${occurrence ? ` (lần ${occurrence})` : ''}${showSection ? ` · ${sectionTitle}` : ''}`,
            shortLabel: duplicate ? `P${sectionIndex + 1}·${number}${occurrence ? `/${occurrence}` : ''}` : String(number),
        }
    })
}

/** Câu đúng/sai đủ mọi ý, các loại còn lại có đáp án khác rỗng. */
export function isAnswerComplete(question: StudentQuestion, answer?: StudentAnswer) {
    if (question.type === 'true_false') {
        const labels = question.statements ?? ['a', 'b', 'c', 'd']
        return answer != null && typeof answer === 'object' && labels.every(label => typeof answer[label] === 'boolean')
    }
    return typeof answer === 'string' && Boolean(answer.trim())
}
