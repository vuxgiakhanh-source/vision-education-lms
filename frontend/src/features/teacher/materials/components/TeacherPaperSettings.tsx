import { Settings } from 'lucide-react'
import { RetryButton } from '../../../../components/RetryButton'
import { AnswerFields, readAnswer } from '../../exams/imports/review/components/TeacherAnswerFields'
import { useInputDialog } from '../../../../components/useInputDialog'
import Link from 'next/link'
import { useEffect, useState, type FormEvent } from 'react'
import { isAxiosError } from 'axios'
import { classifyPaper, hidePaper, renamePaper, type BankPaper } from '../../exams/exam_bank/services/examBankService'
import {
    getPaperScoring,
    savePaperScoring,
    type PaperScoring,
} from '../../exams/scoring/services/paperScoringService'
import { TeacherReviewQuestionTags } from '../../exams/imports/review/components/TeacherReviewQuestionTags'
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
import b from './teacherBankClasses'

const panels = ['Thông tin đề', 'Đáp án', 'Thang điểm', 'Dạng bài và mức độ'] as const
const grades = [10, 11, 12]
const levels = ['Nhận biết', 'Thông hiểu', 'Vận dụng', 'Vận dụng cao']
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
    const [title, setTitle] = useState(paper.title)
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

    async function saveTitle(fields: FormData) {
        const next = String(fields.get('title') ?? '').trim()
        if (!next) throw Error('Nhập tên đề.')
        if (next === title) return 'Tên đề đang khớp với bản đã lưu.'
        const row = await renamePaper(id, title, next)
        setTitle(row.title)
        return 'Đã đổi tên đề. Kỳ thi đã phát hành giữ tên riêng.'
    }

    async function hide() {
        if (busy || !await confirmAction(
            'Đề sẽ không hiện trong Kho đề và Tự luyện chung. Kỳ thi, bài tập và lượt luyện đã giao vẫn dùng đề này.',
            'Ẩn đề')) return
        setBusy(true)
        setError('')
        try {
            await hidePaper(id)
            onUpdated()
            close()
        } catch {
            setError('Chưa ẩn được đề. Thử lại.')
        } finally {
            setBusy(false)
        }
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
        const confirmMessage = 'Đáp án mới chỉ áp dụng cho các kỳ thi và bài tập phát hành sau khi lưu. Điểm các kỳ đã phát hành được giữ nguyên.'
        if (!await confirmAction(confirmMessage + ' Lượt tự luyện đang làm sẽ dùng đáp án mới khi nộp. Kết quả luyện đã nộp được giữ nguyên.', 'Lưu đáp án')) return ''
        const updated = await savePaperAnswers(id, details.version, changes)
        setScore((current) =>
            current?.version === details.version ? { ...current, version: updated.version } : current,
        )
        setDetails(updated)
        return 'Đã lưu đáp án trong Kho đề.'
    }

    async function saveScore(fields: FormData) {
        if (!score?.editable) return ''
        if (score.exam_count > 0 && !await confirmAction('Lưu thang điểm cho các kỳ phát hành sau? Thang điểm các kỳ đã phát hành được giữ nguyên.', 'Áp dụng thang điểm'))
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
        <TeacherBankDialog icon={Settings} title="Cài đặt đề" close={close} busy={busy} wide>
            {inputDialog}
            <div className={b.paperSettings}>
                <div className={b.paperSettingsHead}>
                    <strong>{title}</strong>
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
                        <RetryButton disabled={busy}
                            onClick={() => {
                                setLoadedError(false)
                                reset((n) => n + 1)
                                reload((n) => n + 1)
                            }}>Tải lại</RetryButton>
                    </p>
                )}
                {!loadedError && (!details || !topics || !score) && <p role="status">Đang tải dữ liệu đề…</p>}

                <section className={b.settingsSection} hidden={tab !== panels[0]}>
                    <form onSubmit={(event) => void save(event, saveTitle)}>
                        <label>
                            Tên đề
                            <input name="title" required maxLength={255} defaultValue={title} key={title} />
                        </label>
                        <div className={b.paperSettingGrid}>
                            <button disabled={busy} className={b.primary}>
                                Đổi tên
                            </button>
                            {paper.source_kind && (
                                <Link className={`${b.primary} flex items-center justify-center`} href={'/teacher-materials/import?paper=' + id}>
                                    Sửa câu
                                </Link>
                            )}
                            <button type="button" disabled={busy} onClick={() => void hide()}>
                                Ẩn khỏi Kho
                            </button>
                        </div>
                    </form>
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
                                <select name="category" required defaultValue={labels?.category ?? ''}>
                                    <option value="">Chọn loại đề</option>
                                    {categories.map(c => <option key={c}>{c}</option>)}
                                </select>
                            </label>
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
                                        <AnswerFields grid={b.paperSettingGrid} question={q} answer={details.answers[q.id]} />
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
                                            <div className="flex flex-wrap items-center gap-1.5"><TeacherReviewQuestionTags folders={folders} number={q.number}
                                                value={q.id in changes ? changes[q.id] ?? undefined : details.question_classification?.[q.id]}
                                                onChange={tag => setChanges(old => ({ ...old, [q.id]: tag ?? null }))} /></div>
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
