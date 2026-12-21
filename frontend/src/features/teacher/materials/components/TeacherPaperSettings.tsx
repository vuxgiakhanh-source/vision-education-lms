import { useInputDialog } from '../../../../components/useInputDialog'
import { useEffect, useState, type FormEvent } from 'react'
import { isAxiosError } from 'axios'
import { classifyPaper, type BankPaper } from '../../exams/exam_bank/services/examBankService'
import {
    getPaperScoring,
    savePaperScoring,
    type PaperScoring,
} from '../../exams/scoring/services/paperScoringService'
import { TeacherReviewQuestionTags } from '../../exams/imports/review/components/TeacherReviewQuestionTags'
import '../../exams/imports/review/components/TeacherExamReview.css'
import type { QuestionClassification, PaperAnswer } from '../../exams/imports/review/services/reviewPaperService'
import {
    getPaperDetails,
    getPaperTopics,
    savePaperAnswers,
    savePaperTopics,
    type PaperDetails,
    type PaperTopics,
} from '../services/teacherPaperSettingsService'
import { TeacherBankDialog } from './TeacherBankLayout'
import { useTeacherFolders } from './TeacherFolders'
import b from './TeacherBank.module.css'

const panels = ['Thông tin đề', 'Đáp án', 'Thang điểm', 'Dạng bài và mức độ'] as const
const grades = [10, 11, 12]
const levels = ['Nhận biết', 'Thông hiểu', 'Vận dụng', 'Vận dụng cao']
type Question = PaperDetails['sections'][number]['questions'][number]

function AnswerFields({ question: q, answer }: { question: Question; answer?: PaperAnswer }) {
    if (q.type === 'true_false') {
        const previous = typeof answer === 'object' && !Array.isArray(answer) ? answer : {}
        return (
            <div className={b.paperSettingGrid}>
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

function readAnswer(data: FormData, q: Question): PaperAnswer | null {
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

export function TeacherPaperSettings({
    paper,
    categories,
    close,
    onUpdated,
    onAssign,
}: {
    paper: BankPaper
    categories: string[]
    close: () => void
    onUpdated: () => void
    onAssign?: () => void
}) {
    const { confirmAction, inputDialog } = useInputDialog()
    const [labels, setLabels] = useState(paper.labels)
    const [tab, setTab] = useState<(typeof panels)[number]>(panels[0])
    const [details, setDetails] = useState<PaperDetails>()
    const [topics, setTopics] = useState<PaperTopics>()
    const [score, setScore] = useState<Awaited<ReturnType<typeof getPaperScoring>>>()
    const [forms, reset] = useState(0)
    const [load, reload] = useState(0)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const [loadedError, setLoadedError] = useState(false)
    const [notice, setNotice] = useState('')
    const id = paper.paper_id
    const folders = useTeacherFolders('questions', labels?.grade ?? 0, tab === panels[3])
    const [changes, setChanges] = useState<Record<string, QuestionClassification | null>>({})


    useEffect(() => {
        const controller = new AbortController()
        const { signal } = controller
        Promise.all([getPaperDetails(id, signal), getPaperTopics(id, signal), getPaperScoring(id, signal)]).then(
            ([details, topics, scoring]) => {
                if (signal.aborted) return
                setChanges({})
                setDetails(details)
                setTopics(topics)
                setScore(scoring)
                setLoadedError(false)
            },
            () => {
                if (!signal.aborted) setLoadedError(true)
            },
        )
        return () => controller.abort()
    }, [id, load])

    async function save(event: FormEvent<HTMLFormElement>, action: (fields: FormData) => Promise<string>) {
        event.preventDefault()
        if (busy) return
        const fields = new FormData(event.currentTarget)
        setBusy(true)
        setError('')
        setNotice('')
        try {
            const message = await action(fields)
            if (message) {
                setNotice(message)
                onUpdated()
            }
        } catch (reason) {
            const detail = isAxiosError(reason) ? reason.response?.data?.detail : undefined
            setError(
                typeof detail === 'string'
                    ? detail
                    : !isAxiosError(reason) && reason instanceof Error
                      ? reason.message
                      : 'Chưa lưu được. Kiểm tra các giá trị rồi thử lại.',
            )
        } finally {
            setBusy(false)
        }
    }

    async function saveInfo(fields: FormData) {
        const grade = Number(fields.get('grade'))
        const category = String(fields.get('category') ?? '').trim()
        if (!grades.includes(grade) || !category || category.toLocaleLowerCase('vi') === 'chưa phân loại') {
            throw Error('Chọn khối và nhập loại đề hợp lệ.')
        }
        const row = await classifyPaper({ ...paper, labels }, { grade, category })
        setLabels(row.labels)
        return 'Đã lưu thông tin đề.'
    }

    async function saveAnswers(fields: FormData) {
        if (!details) return ''
        const changes: Record<string, PaperAnswer | null> = {}
        for (const section of details.sections) {
            for (const q of section.questions) {
                const value = readAnswer(fields, q)
                const old = details.answers[q.id] ?? null
                const sameShortAnswer =
                    typeof value === 'string' && Array.isArray(old) && old.length === 1 && old[0] === value
                if (!sameShortAnswer && JSON.stringify(value) !== JSON.stringify(old)) changes[q.id] = value
            }
        }
        if (!Object.keys(changes).length) return 'Đáp án đang khớp với bản đã lưu.'
        const confirmMessage =
            details.status === 'locked'
                ? 'Lưu đáp án mới và chấm lại các bài đã nộp dùng đề này?'
                : 'Lưu đáp án mới? Nếu đề đã được phát hành ở tab khác, các bài đã nộp sẽ được chấm lại.'
        if (!await confirmAction(confirmMessage + ' Lượt tự luyện đang làm sẽ dùng đáp án mới khi nộp. Kết quả luyện đã nộp được giữ nguyên.', 'Lưu đáp án')) return ''
        const updated = await savePaperAnswers(id, details.version, changes)
        setScore((current) =>
            current?.version === details.version ? { ...current, version: updated.version } : current,
        )
        setDetails(updated)
        return updated.regraded ? 'Đã lưu đáp án và chấm lại ' + updated.regraded + ' bài.' : 'Đã lưu đáp án.'
    }

    async function saveScore(fields: FormData) {
        if (!score?.editable) return ''
        if (score.exam_count > 0 && !await confirmAction('Áp dụng thang điểm mới cho tất cả kỳ thi đang dùng đề này?', 'Áp dụng thang điểm'))
            return ''
        const scoring: PaperScoring = {
            total: String(fields.get('total')),
            sections: score.scoring.sections.map((part, index) => ({
                ...part,
                points: String(fields.get('points-' + index)),
                ...(part.true_false && {
                    true_false: { mode: fields.get('rule-' + index) === 'thpt' ? 'thpt' : 'equal' },
                }),
            })),
        }
        const updated = await savePaperScoring(id, score.version, scoring)
        setDetails((current) =>
            current?.version === score.version ? { ...current, version: updated.version } : current,
        )
        setScore(updated)
        return 'Đã lưu thang điểm.'
    }

    async function saveMetadata(fields: FormData) {
        if (!topics || !details) return ''
        const grade = String(fields.get('practice'))
        const next: PaperTopics = {
            topics: { ...topics.topics },
            practice: { ...topics.practice, difficulties: { ...topics.practice.difficulties } },
        }
        if (tab === panels[0]) {
            next.practice.grade = grade === '' ? null : Number(grade)
            if (
                next.practice.grade !== topics.practice.grade &&
                !await confirmAction('Đổi đối tượng tự luyện có thể đóng lượt đang làm. Lưu thay đổi hiển thị?', 'Lưu thay đổi')
            )
                return ''
        } else {
            next.topics = {}
            next.practice.difficulties = {}
            for (const section of details.sections) {
                for (const q of section.questions) {
                    const name = String(fields.get('type-' + q.id) ?? '')
                        .trim()
                        .replace(/\s+/g, ' ')
                    const level = String(fields.get('level-' + q.id) ?? '')
                    if (name) next.topics[q.id] = name
                    if (level) next.practice.difficulties[q.id] = level
                }
            }
        }
        const updatedTags = { ...details.question_classification }
        const editingTags = tab === panels[3]
        await savePaperTopics(id, topics, next, editingTags ? changes : undefined, details.question_classification)
        if (editingTags) {
            for (const [key, tag] of Object.entries(changes)) {
                if (tag) updatedTags[key] = tag
                else delete updatedTags[key]
            }
            setDetails({ ...details, question_classification: updatedTags })
            setChanges({})
        }
        setTopics(next)
        return tab === panels[0] ? 'Đã lưu thiết lập hiển thị.' : 'Đã lưu dạng bài và mức độ.'
    }

    return (
        <TeacherBankDialog title="Cài đặt đề" close={close} busy={busy} wide>
            {inputDialog}
            <div className={b.paperSettings}>
                <div className={b.paperSettingsHead}>
                    <strong>{paper.title}</strong>
                    {onAssign && (
                        <button type="button" disabled={busy} onClick={onAssign}>
                            Giao đề
                        </button>
                    )}
                </div>
                <div className={b.settingsNav} aria-label="Các phần cài đặt">
                    {panels.map((label) => (
                        <button
                            type="button"
                            key={label}
                            disabled={busy}
                            aria-pressed={tab === label}
                            onClick={() => {
                                setTab(label)
                                setError('')
                                setNotice('')
                            }}
                        >
                            {label}
                        </button>
                    ))}
                </div>
                {loadedError && (
                    <p role="alert">
                        Chưa tải được dữ liệu đề.{' '}
                        <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                                setLoadedError(false)
                                reset((n) => n + 1)
                                reload((n) => n + 1)
                            }}
                        >
                            Tải lại
                        </button>
                    </p>
                )}
                {!loadedError && (!details || !topics || !score) && <p role="status">Đang tải dữ liệu đề…</p>}

                <section className={b.settingsSection} hidden={tab !== panels[0]}>
                    <form onSubmit={(event) => void save(event, saveInfo)}>
                        <div className={b.paperSettingGrid}>
                            <label>
                                Khối
                                <select name="grade" required defaultValue={labels?.grade ?? ''}>
                                    <option value="">Chọn khối</option>
                                    {grades.map((g) => (
                                        <option value={g} key={g}>
                                            Khối {g}
                                        </option>
                                    ))}
                                </select>
                            </label>
                            <label>
                                Loại đề
                                <input
                                    name="category"
                                    list="bank-settings-categories"
                                    required
                                    maxLength={50}
                                    defaultValue={labels?.category ?? ''}
                                />
                            </label>
                            <datalist id="bank-settings-categories">
                                {categories.map((c) => (
                                    <option key={c} value={c} />
                                ))}
                            </datalist>
                        </div>
                        <button disabled={busy} className={b.primary}>
                            Lưu thông tin đề
                        </button>
                    </form>
                    {topics && (
                        <form key={forms} onSubmit={(event) => void save(event, saveMetadata)}>
                            <label>
                                Hiển thị trong Tự luyện
                                <select name="practice" defaultValue={topics.practice.grade ?? ''}>
                                    <option value="0">Ẩn khỏi Tự luyện</option>
                                    <option value="">Tự động theo khối đã thi và có kết quả</option>
                                    {grades.map((g) => (
                                        <option value={g} key={g}>
                                            Hiện cho khối {g}
                                        </option>
                                    ))}
                                </select>
                            </label>
                            <small>
                                Lịch giao bài và quyền truy cập của học sinh vào các bài đã giao được quản lý trong
                                Phòng thi ảo.
                            </small>
                            <button disabled={busy} className={b.primary}>
                                Lưu hiển thị
                            </button>
                        </form>
                    )}
                </section>

                {details && (
                    <form
                        key={'answers-' + forms}
                        hidden={tab !== panels[1]}
                        onSubmit={(event) => void save(event, saveAnswers)}
                    >
                        {details.sections.map((section, index) => (
                            <fieldset className={b.settingPart} key={index}>
                                <legend>{section.title || 'Phần ' + (index + 1)}</legend>
                                {section.questions.map((q) => (
                                    <div className={b.settingQuestion} key={q.id}>
                                        <strong>
                                            Câu {q.number}
                                            {q.page && ' · Trang ' + q.page}
                                        </strong>
                                        <AnswerFields question={q} answer={details.answers[q.id]} />
                                    </div>
                                ))}
                            </fieldset>
                        ))}
                        <button className={b.primary} disabled={busy}>
                            Lưu đáp án
                        </button>
                    </form>
                )}

                {details && score && (
                    <form
                        key={'score-' + forms}
                        hidden={tab !== panels[2]}
                        onSubmit={(event) => void save(event, saveScore)}
                    >
                        {score.blocked_reason && <p>{score.blocked_reason}</p>}
                        <label>
                            Tổng điểm
                            <input
                                required
                                name="total"
                                type="number"
                                min="0.01"
                                step="any"
                                defaultValue={score.scoring.total}
                                disabled={!score.editable}
                            />
                        </label>
                        {score.scoring.sections.map((part, index) => (
                            <fieldset className={b.settingPart} key={index}>
                                <legend>{details.sections[index]?.title || 'Phần ' + (index + 1)}</legend>
                                <div className={b.paperSettingGrid}>
                                    <label>
                                        Điểm của phần
                                        <input
                                            required
                                            name={'points-' + index}
                                            type="number"
                                            min="0"
                                            step="any"
                                            defaultValue={part.points}
                                            disabled={!score.editable}
                                        />
                                    </label>
                                    {part.true_false && (
                                        <label>
                                            Cách chấm đúng sai
                                            <select
                                                name={'rule-' + index}
                                                defaultValue={part.true_false.mode}
                                                disabled={!score.editable}
                                            >
                                                <option value="thpt">Bậc thang THPT</option>
                                                <option value="equal">Chia đều theo ý</option>
                                            </select>
                                        </label>
                                    )}
                                </div>
                            </fieldset>
                        ))}
                        <button className={b.primary} disabled={busy || !score.editable}>
                            Lưu thang điểm
                        </button>
                    </form>
                )}

                {details && topics && (
                    <form
                        key={'types-' + forms}
                        hidden={tab !== panels[3]}
                        onSubmit={(event) => void save(event, saveMetadata)}
                    >
                        {details.sections.map((section, index) => (
                            <fieldset className={b.settingPart} key={index}>
                                <legend>{section.title || 'Phần ' + (index + 1)}</legend>
                                {section.questions.map((q) => (
                                    <div className={b.settingQuestion} key={q.id}>
                                        <strong>Câu {q.number}</strong>
                                        <div className={b.paperSettingGrid}>
                                            <TeacherReviewQuestionTags folders={folders}
                                                value={q.id in changes ? changes[q.id] ?? undefined : details.question_classification?.[q.id]}
                                                onChange={tag => setChanges(old => ({ ...old, [q.id]: tag ?? null }))} />
                                            <label>
                                                Chủ đề (tùy chọn)
                                                <input
                                                    name={'type-' + q.id}
                                                    maxLength={100}
                                                    defaultValue={topics.topics[q.id] ?? ''}
                                                    placeholder="Ví dụ: Ôn cuối kỳ"
                                                />
                                            </label>
                                            <label>
                                                Mức độ
                                                <select
                                                    name={'level-' + q.id}
                                                    aria-label={'Mức độ câu ' + q.number}
                                                    defaultValue={topics.practice.difficulties[q.id] ?? ''}
                                                >
                                                    <option value="">Chưa xếp mức độ</option>
                                                    {levels.map((level) => (
                                                        <option key={level}>{level}</option>
                                                    ))}
                                                </select>
                                            </label>
                                        </div>
                                    </div>
                                ))}
                            </fieldset>
                        ))}
                        <button className={b.primary} disabled={busy}>
                            Lưu dạng bài và mức độ
                        </button>
                    </form>
                )}
                <div aria-live="polite">{busy ? 'Đang lưu…' : notice}</div>
                {error && <p role="alert">{error}</p>}
            </div>
        </TeacherBankDialog>
    )
}
