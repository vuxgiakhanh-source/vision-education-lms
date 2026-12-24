import type { PdfQuestionKind } from '../../../../../../components/exams/examSourceService'

// Dùng chung cho màn duyệt Word và PDF: nhãn phần ngắn và gom phần theo đề khi tệp gộp nhiều đề.
export const questionKindLabel: Record<PdfQuestionKind, string> = {
    multiple_choice: 'Trắc nghiệm',
    true_false: 'Đúng/Sai',
    short_answer: 'Trả lời ngắn',
    unknown: 'Chưa rõ loại',
}

export type ReviewPart = {
    title: string
    // Phần thuộc đề thứ mấy trong tệp. Thiếu thì coi là đề 1.
    exam?: number
    questions: { kind: PdfQuestionKind }[]
}

type PartGroup<T> = { exam: number | null; items: { item: T; index: number; position: number }[] }

// Gom phần theo đề khi tệp có nhiều đề; một đề thì để một nhóm phẳng (exam = null).
// position: thứ tự của phần trong đề của nó (đếm từ 1), để phần không có tiêu đề vẫn có tên "Phần 1".
export function partGroups<T extends ReviewPart>(parts: T[]): PartGroup<T>[] {
    const groups: PartGroup<T>[] = []
    const many = new Set(parts.map((part) => part.exam ?? 1)).size > 1
    parts.forEach((item, index) => {
        const exam = many ? item.exam ?? 1 : null
        const last = groups.at(-1)
        if (last && last.exam === exam) last.items.push({ item, index, position: last.items.length + 1 })
        else groups.push({ exam, items: [{ item, index, position: 1 }] })
    })
    return groups
}

// Nhãn ngắn "Phần I · Trắc nghiệm · 12 câu". kind: loại cô đã chọn cho phần; không có thì lấy loại chung của các câu.
export function partLabel(part: ReviewPart, position: number, kind?: PdfQuestionKind) {
    const roman = part.title.normalize('NFC').match(/^\s*phần\s+([IVX]+|\d+)/i)?.[1]?.toUpperCase()
    const kinds = new Set(part.questions.map((question) => question.kind))
    const shown = kind && kind !== 'unknown' ? kind : kinds.size === 1 ? [...kinds][0] : undefined
    return [
        `Phần ${roman ?? position}`,
        shown && shown !== 'unknown' ? questionKindLabel[shown] : null,
        `${part.questions.length} câu`,
    ].filter(Boolean).join(' · ')
}

// Các <option> của ô chọn phần, gom vào <optgroup> "Đề n" khi tệp có nhiều đề. Giá trị là chỉ số phần trong `parts`.
export function TeacherReviewPartOptions<T extends ReviewPart>({ parts, kindOf }: {
    parts: T[]
    kindOf?: (index: number) => PdfQuestionKind
}) {
    const option = ({ item, index, position }: PartGroup<T>['items'][number]) => (
        <option key={index} value={index} title={item.title}>{partLabel(item, position, kindOf?.(index))}</option>
    )
    return partGroups(parts).map((group) => group.exam === null
        ? group.items.map(option)
        : <optgroup key={group.exam} label={`Đề ${group.exam}`}>{group.items.map(option)}</optgroup>)
}
