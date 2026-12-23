import type { SavedReviewPaper, PaperAnswer } from '../services/reviewPaperService'

type Question = SavedReviewPaper['sections'][number]['questions'][number]

export function AnswerFields({ question: q, answer, grid }: { question: Question; answer?: PaperAnswer; grid?: string }) {
    if (q.type === 'true_false') {
        const previous = typeof answer === 'object' && !Array.isArray(answer) ? answer : {}
        return (
            <div className={grid ?? 'grid grid-cols-2 gap-2 sm:grid-cols-4'}>
                {(q.statements ?? ['a', 'b', 'c', 'd']).map((key) => (
                    <label key={key}>
                        Ý {key}
                        <select name={q.id + ':' + key} defaultValue={key in previous ? String(previous[key]) : ''}>
                            <option value="">Chưa chọn</option>
                            <option value="true">Đúng</option>
                            <option value="false">Sai</option>
                        </select>
                    </label>
                ))}
            </div>
        )
    }
    if (q.type === 'multiple_choice') {
        return (
            <label>
                Đáp án
                <select
                    name={q.id}
                    aria-label={'Đáp án câu ' + q.number}
                    defaultValue={typeof answer === 'string' ? answer : ''}
                >
                    <option value="">Chưa chọn</option>
                    {(q.options ?? ['A', 'B', 'C', 'D']).map((key) => (
                        <option key={key}>{key}</option>
                    ))}
                </select>
            </label>
        )
    }
    return (
        <label>
            Đáp án trả lời ngắn
            <textarea
                name={q.id}
                rows={2}
                defaultValue={Array.isArray(answer) ? answer.join('\n') : typeof answer === 'string' ? answer : ''}
                placeholder="Mỗi đáp án được chấp nhận viết trên một dòng"
            />
        </label>
    )
}

export function readAnswer(data: FormData, q: Question): PaperAnswer | null {
    if (q.type === 'true_false') {
        const keys = q.statements ?? ['a', 'b', 'c', 'd']
        const entries = keys.map((key) => [key, data.get(q.id + ':' + key)] as const)
        if (entries.every(([, value]) => !value)) return null
        if (entries.some(([, value]) => !value))
            throw Error('Câu ' + q.number + ' cần chọn Đúng hoặc Sai cho đủ các ý.')
        return Object.fromEntries(entries.map(([key, value]) => [key, value === 'true']))
    }
    const value = String(data.get(q.id) ?? '').trim()
    if (q.type === 'multiple_choice' || !value) return value || null
    const lines = value
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
    return lines.length === 1 ? lines[0] : lines
}
