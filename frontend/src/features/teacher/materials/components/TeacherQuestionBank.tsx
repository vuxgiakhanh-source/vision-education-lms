import { useInputDialog } from '../../../../components/useInputDialog'
import { splitQuestionEdit } from '../../../../components/exams/ExamQuestionText'
import { MathFormula } from '../../../../lib/math'
import { KnowledgeFilter } from '../../../../components/KnowledgeFilter'
import { useTeacherFolders } from './TeacherFolders'
import { useEffect, useState, useRef, type FormEvent } from 'react'
import { isAxiosError } from 'axios'
import { useLiveRevision } from '../../../../lib/useLiveRevision'
import {
    createPaperFromQuestions,
    deleteBankQuestion,
    getQuestions,
    saveQuestion,
    type Question,
} from '../services/teacherQuestionService'
import { useAuthProfile } from '../../../auth/guards/AuthGuard'
import { useRouter } from 'next/navigation'
import { TeacherPaperTopicsDialog } from '../../exams/paper_topics/TeacherPaperTopicsDialog'
import { startExamDraft } from '../../exams/drafts/startExamDraft'
import { Plus, Pencil, X, Layers } from 'lucide-react'
import {
    ChartNoAxesColumn,
    Copy,
    Dices,
    Eye,
    FileText,
    Folder,
    GraduationCap,
    NotebookPen,
    Trash2,
    Zap,
} from 'lucide-react'
import {
    TeacherBankDialog,
    TeacherBankFilter,
    TeacherBankSearch,
} from './TeacherBankLayout'
import { matchMatrix } from './questionMatrix'
import b from './TeacherBank.module.css'
import { searchText } from '../../../../lib/text'
import s from '../TeacherMaterials.module.css'

function QuestionText({ text }: { text: string }) {
    const { parts } = splitQuestionEdit(text.normalize('NFC'), [])
    return <>{parts.map((part, index) =>
        typeof part === 'string' ? part : 'latex' in part ? <MathFormula key={index} latex={part.latex} /> : null,
    )}</>
}

const optionLabels = ['A', 'B', 'C', 'D'] as const
const statementLabels = ['a', 'b', 'c', 'd'] as const
const formats = { short_answer: 'Trả lời ngắn', multiple_choice: 'Trắc nghiệm', true_false: 'Đúng/Sai' } as const
type QuestionFormat = keyof typeof formats

function formatOf(question?: Question): QuestionFormat {
    if (!question?.options) return 'short_answer'
    return 'a' in question.options ? 'true_false' : 'multiple_choice'
}
const levels = ['Nhận biết', 'Thông hiểu', 'Vận dụng', 'Vận dụng cao']

function randomQuestions(source: Question[], count: number) {
    const available = [...source]
    for (let index = 0; index < count; index++) {
        const swap = index + Math.floor(Math.random() * (available.length - index))
        const previous = available[index]
        available[index] = available[swap]
        available[swap] = previous
    }
    return available.slice(0, count).map(({ id, version }) => ({ id, version }))
}

type BuildKind = 'exam' | 'practice' | 'homework'

function answerIssue(question: Question) {
    const length = Array.from(question.answer.trim()).length
    if (!length) return 'Chưa có đáp án.'
    if (formatOf(question) === 'true_false' && question.answer.includes('-')) return 'Chưa chọn Đúng hoặc Sai cho đủ bốn ý.'
    if (formatOf(question) === 'short_answer' && length > 50) return 'Đáp án dài ' + length + ' ký tự.'
    return ''
}

export function TeacherQuestionBank() {
    const { confirmAction, inputDialog } = useInputDialog()
    const profile = useAuthProfile()
    const router = useRouter()
    const [questions, setQuestions] = useState<Question[]>([])
    const [grade, setGrade] = useState('')
    const folders = useTeacherFolders('questions', Number(grade))
    const [chapter, setChapter] = useState('')
    const [branch, setBranch] = useState('')
    const chapters = folders.options.filter(node => node.kind === 'folder' && node.depth === 1)
    const activeChapter = chapters.some(node => node.id === chapter) ? chapter : ''
    const chapterGroups = chapters.filter(node => !activeChapter || node.id === activeChapter)
    const chapterIds = new Set(chapterGroups.map(node => node.id))
    const branchOptions = folders.options.filter(node => chapterIds.has(node.ancestorIds[0]))
    const activeBranch = branchOptions.some(node => node.id === branch) ? branch : ''
    const [level, setLevel] = useState('')
    const [formatFilter, setFormatFilter] = useState('')
    const [query, setQuery] = useState('')
    const [editing, setEditing] = useState<Question>()
    const [editFormat, setEditFormat] = useState<QuestionFormat>('short_answer')
    const modal = useRef<HTMLDialogElement>(null)
    const newId = useRef('')
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState('')
    const [failed, setFailed] = useState(false)
    const [reload, setReload] = useState(0)
    const [selection, setSelection] = useState<Pick<Question, 'id' | 'version'>[]>([])
    const [naming, setNaming] = useState<BuildKind>()
    const [matrix, setMatrix] = useState(false)
    const [matrixVersion, setMatrixVersion] = useState<number>()
    const [building, setBuilding] = useState(false)
    const [deleting, setDeleting] = useState<string>()
    const [buildError, setBuildError] = useState('')
    const [drawCount, setDrawCount] = useState<string | null>(null)
    const [drawError, setDrawError] = useState('')
    const [answerIssues, setAnswerIssues] = useState<{ id: string; position: number; reason: string }[]>([])
    const creation = useRef<{ signature: string; key: string }>(null)
    const live = useLiveRevision(true, 'questions')
    useEffect(() => {
        const controller = new AbortController()
        getQuestions(controller.signal)
            .then((rows) => {
                if (controller.signal.aborted) return
                setQuestions(rows)
                setFailed(false)
            })
            .catch(() => {
                if (!controller.signal.aborted) setFailed(true)
            })
        return () => controller.abort()
    }, [live, reload])
    const visible = questions.filter(
        (q) =>
            (!grade || q.grade === grade) &&
            (!(activeBranch || activeChapter) || folders.ancestors(q.id, q.grade).includes(activeBranch || activeChapter)) &&
            (!level || q.level === level) &&
            (!formatFilter || formats[formatOf(q)] === formatFilter) &&
            searchText(q.id + ' ' + q.content + ' ' + q.topic).includes(searchText(query)),
    )
    function drawQuestions() {
        const max = visible.length
        if (!max || building || deleting) return
        const count = Number(drawCount ?? Math.min(10, max))
        if (!Number.isInteger(count) || count <= 0 || count > max) {
            setDrawError(`Nhập số câu từ 1 đến ${max}.`)
            return
        }
        setDrawError('')
        setMatrixVersion(undefined)
        setSelection(randomQuestions(visible, count))
        setBuildError('')
        setAnswerIssues([])
    }

    async function remove(question: Question) {
        if (deleting || building || !await confirmAction('Xóa câu khỏi ngân hàng? Các đề đã tạo vẫn giữ câu này.', 'Xóa câu', true)) return
        setDeleting(question.id)
        setAnswerIssues([])
        setBuildError('')
        try {
            await deleteBankQuestion(question)
            setSelection((previous) => previous.filter((item) => item.id !== question.id))
        } catch (reason) {
            setBuildError(
                isAxiosError(reason) && reason.response?.status === 409
                    ? 'Câu hỏi đã thay đổi. Hãy kiểm tra bản mới trước khi xóa.'
                    : 'Chưa xác nhận được thao tác xóa.',
            )
        } finally {
            setDeleting(undefined)
            setReload((n) => n + 1)
        }
    }
    function open(q?: Question, copying = false) {
        if (saving) return
        newId.current = crypto.randomUUID()
        setError('')
        setEditFormat(formatOf(q))
        duplicate(copying ? q : undefined)
        setEditing(copying ? undefined : q)
        modal.current?.showModal()
    }

    const [practicePaper, setPracticePaper] = useState<{ paper_id: number; title: string }>()

    async function buildPaper(kind: BuildKind, title?: string) {
        if (!profile || building || !selection.length) return
        setAnswerIssues([])
        const byId = new Map(questions.map(question => [question.id, question]))
        const issues = selection.flatMap(({ id }, index) => {
            const question = byId.get(id)
            const reason = question ? answerIssue(question) : 'Câu hỏi không còn trong danh sách.'
            return reason ? [{ id, position: index + 1, reason }] : []
        })
        if (issues.length || selection.length > 100) {
            setAnswerIssues(issues)
            setBuildError(selection.length > 100
                ? 'Mỗi đề ghép tối đa 100 câu.'
                : 'Chưa thể ghép đề. Kiểm tra đáp án các câu bên dưới.')
            return
        }
        setBuildError('')
        if (!title) {
            setNaming(kind)
            return
        }
        const version = matrixVersion ?? folders.version
        const signature = JSON.stringify([title.trim(), selection, version])
        if (creation.current?.signature !== signature) creation.current = { signature, key: crypto.randomUUID() }
        setBuilding(true)
        setBuildError('')
        try {
            const paper = await createPaperFromQuestions(title.trim(), creation.current.key, selection, version)
            setNaming(undefined)
            setMatrixVersion(undefined)
            if (kind === 'practice') {
                setPracticePaper({ paper_id: paper.paper_id, title: title.trim() })
                setSelection([])
                creation.current = null
            } else router.push(startExamDraft(profile.id, paper.paper_id, kind))
        } catch (reason) {
            setBuildError(
                isAxiosError(reason) && typeof reason.response?.data?.detail === 'string'
                    ? reason.response.data.detail
                    : 'Chưa tạo được đề. Kiểm tra các câu đã chọn rồi thử lại.',
            )
        } finally {
            setBuilding(false)
        }
    }
    async function save(e: FormEvent<HTMLFormElement>) {
        e.preventDefault()
        if (saving) return
        const data = new FormData(e.currentTarget)
        const value = (key: string) => String(data.get(key) ?? '').trim()
        const question = {
            id: editing?.id ?? newId.current,
            version: editing?.version ?? 0,
            grade: value('grade'),
            topic: value('topic'),
            level: value('level'),
            content: value('content'),
            options: editFormat === 'short_answer' ? null : Object.fromEntries(
                (editFormat === 'true_false' ? statementLabels : optionLabels).map(key => [key, value('option-' + key)]),
            ),
            answer: editFormat === 'true_false'
                ? statementLabels.map(key => value('answer-' + key) || '-').join('')
                : value('answer'),
        }
        if (!question.content || !question.topic) return
        if (question.options && Object.values(question.options).some(text => !text)) {
            setError(editFormat === 'true_false' ? 'Nhập đủ bốn ý.' : 'Nhập đủ bốn phương án.')
            return
        }
        setSaving(true)
        try {
            const saved = await saveQuestion(question)
            setQuestions((old) => [saved, ...old.filter((q) => q.id !== saved.id)])
            setAnswerIssues([])
            setBuildError('')
            setSelection((old) =>
                old.map(item => item.id === saved.id ? { id: saved.id, version: saved.version } : item),
            )
        } catch (reason) {
            setError(
                isAxiosError(reason) && reason.response?.status === 409
                    ? 'Câu hỏi đã thay đổi. Sao chép nội dung rồi mở lại bản mới.'
                    : 'Chưa lưu được câu hỏi. Kiểm tra kết nối rồi thử lại.',
            )
            return
        } finally {
            setSaving(false)
            setReload((n) => n + 1)
        }
        setChapter('')
        setBranch('')
        setQuery('')
        setGrade('')
        setLevel('')
        setFormatFilter('')
        modal.current?.close()
    }
    const [view, preview] = useState<Question>()
    const [copy, duplicate] = useState<Question>()
    const rows = [...visible].sort((a, z) => a.id.localeCompare(z.id))
    const selected = new Set(selection.map((q) => q.id))
    const chosen = questions.filter((q) => selected.has(q.id))
    const viewBranch = view ? folders.ancestors(view.id, view.grade) : []
    const viewPlacement = folders.options.find(node => node.id === viewBranch[viewBranch.length - 1])
    const viewType = viewPlacement?.kind === 'type' ? viewPlacement : undefined
    const viewKnowledge = viewType ? folders.options.find(node => node.id === viewType.parent) : viewPlacement
    const groups = new Map<string, number>()
    const folderNames = new Map(folders.options.map((o) => [o.id, o.name]))
    function subject(q: Question) {
        const id = folders.ancestors(q.id, q.grade).at(-1)
        return (id && folderNames.get(id)) || q.topic
    }
    for (const q of chosen) {
        const name = 'Khối ' + q.grade + ' · ' + subject(q)
        groups.set(name, (groups.get(name) ?? 0) + 1)
    }
    const selectable = rows
    const all = selectable.length > 0 && selectable.every((q) => selected.has(q.id))
    function toggle(items: Question[], checked: boolean) {
        const ids = new Set(items.map((q) => q.id))
        const other = selection.filter((q) => !ids.has(q.id))
        setMatrixVersion(undefined)
        if (!checked) setSelection(other)
        else {
            const next = [
                ...selection,
                ...items.filter((q) => !selected.has(q.id)).map(({ id, version }) => ({ id, version })),
            ]
            setSelection(next)
        }
        setBuildError('')
        setAnswerIssues([])
    }
    return (
        <section className={b.bank} data-bank="questions">
            {inputDialog}
            <div className={b.tools + ' ' + b.strip}>
                <TeacherBankSearch placeholder="Tìm nội dung, chủ đề…" query={query} change={value => { setQuery(value); setDrawCount(null); setDrawError('') }} />
                <TeacherBankFilter
                    icon={GraduationCap}
                    label="Tất cả khối"
                    options={['10', '11', '12']}
                    value={grade}
                    change={(v) => {
                        setDrawCount(null)
                        setDrawError('')
                        setGrade(v)
                        setChapter('')
                        setBranch('')
                    }}
                />
                <KnowledgeFilter label="Chương" searchLabel="Tìm chương" clearLabel="Mọi chương"
                    options={chapters} value={activeChapter}
                    groups={['10', '11', '12'].map(id => ({ id, label: 'Khối ' + id }))}
                    change={id => {
                        setDrawCount(null)
                        setDrawError('')
                        setChapter(id)
                        setBranch('')
                    }} />
                <div className={b.folders}>
                    <KnowledgeFilter label="Bài / Dạng bài" searchLabel="Tìm bài hoặc dạng" clearLabel="Mọi bài và dạng"
                        options={branchOptions} value={activeBranch} change={id => { setBranch(id); setDrawCount(null); setDrawError('') }}
                        groups={chapterGroups.map(node => ({ id: node.id, label: node.label }))} />
                    {folders.control}
                </div>
                <TeacherBankFilter
                    icon={ChartNoAxesColumn}
                    label="Tất cả mức độ"
                    options={levels}
                    value={level}
                    change={value => { setLevel(value); setDrawCount(null); setDrawError('') }}
                />
                <TeacherBankFilter icon={FileText} label="Mọi hình thức" options={Object.values(formats)}
                    value={formatFilter} change={value => {
                        setFormatFilter(value)
                        setDrawCount(null)
                        setDrawError('')
                    }} />
                <button className={b.primary} onClick={() => open()}>
                    <Plus />
                    Thêm câu hỏi
                </button>
            </div>
            <div className={b.split} data-selection={selection.length ? "active" : "empty"}>
                <section className={b.panel}>
                    <div className={b.heading}>
                        <h2 id="question-list-heading">
                            <Layers />
                            Danh sách câu hỏi ({rows.length})
                        </h2>
                        <div className={b.actions}>
                            <span className={b.badge}>Đã chọn {selection.length} câu</span>
                            {chosen.length > 0 &&
                                groups.size > 0 &&
                                new Set(chosen.map((q) => q.grade)).size === 1 &&
                                folders.picker(
                                    chosen.map((q) => q.id),
                                    chosen[0].grade,
                                )}
                        </div>
                    </div>
                    {failed ? (
                        <button onClick={() => setReload((n) => n + 1)}>Chưa tải được câu hỏi. Thử lại</button>
                    ) : !rows.length ? (
                        <p className={b.empty}>
                            {questions.length
                                ? 'Không tìm thấy câu hỏi phù hợp.'
                                : 'Chưa có câu hỏi. Chọn “Thêm câu hỏi” để bắt đầu.'}
                        </p>
                    ) : (
                        <div className={b.wrap} role="region" aria-labelledby="question-list-heading" tabIndex={0}
                            key={JSON.stringify([grade, activeChapter, activeBranch, level, formatFilter, query])}>
                            <table className={b.questions}>
                                <thead>
                                    <tr>
                                        <th>
                                            <input
                                                type="checkbox"
                                                aria-label="Chọn tất cả câu theo bộ lọc"
                                                checked={all}
                                                disabled={building || !selectable.length}
                                                onChange={(e) => toggle(selectable, e.target.checked)}
                                            />
                                        </th>
                                        <th>Nội dung câu hỏi</th>
                                        <th>Phân loại</th>
                                        <th>Mức độ</th>
                                        <th>Đáp án</th>
                                        <th>Thao tác</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {rows.map((q) => (
                                        <tr key={q.id}>
                                            <td>
                                                <input
                                                    type="checkbox"
                                                    aria-label={'Chọn câu ' + q.id}
                                                    checked={selected.has(q.id)}
                                                    disabled={building}
                                                    onChange={(e) => toggle([q], e.target.checked)}
                                                />
                                            </td>
                                            <td className={b.title}>
                                                <button onClick={() => preview(q)}>
                                                    <strong><QuestionText text={q.content} /></strong>
                                                </button>
                                            </td>
                                            <td>
                                                <div className={b.tags}>
                                                    <span>Khối {q.grade}</span>
                                                    <span title={subject(q)}>{subject(q)}</span>
                                                </div>
                                            </td>
                                            <td>
                                                <span className={b.badge} data-level={levels.indexOf(q.level)}>
                                                    {q.level}
                                                </span>
                                            </td>
                                            <td>
                                                <span className={b.answer} title={q.answer}>
                                                    {q.answer || '—'}
                                                </span>
                                            </td>
                                            <td>
                                                <div className={b.actions}>
                                                    <button
                                                        title="Xem câu hỏi"
                                                        data-row-action="view"
                                                        aria-label="Xem câu hỏi"
                                                        onClick={() => preview(q)}
                                                    >
                                                        <Eye />
                                                    </button>
                                                    <button
                                                        title="Chỉnh sửa"
                                                        data-row-action="edit"
                                                        aria-label="Chỉnh sửa"
                                                        disabled={building}
                                                        onClick={() => open(q)}
                                                    >
                                                        <Pencil />
                                                    </button>
                                                    <button
                                                        title="Sao chép"
                                                        data-row-action="copy"
                                                        aria-label="Sao chép"
                                                        onClick={() => open(q, true)}
                                                    >
                                                        <Copy />
                                                    </button>
                                                    <button
                                                        title="Xóa"
                                                        data-row-action="delete"
                                                        aria-label="Xóa"
                                                        disabled={!!deleting || building}
                                                        onClick={() => void remove(q)}
                                                    >
                                                        <Trash2 />
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </section>
                <aside className={b.side}>
                    <h2>
                        <Folder />
                        Câu hỏi đã chọn <span className={b.badge}>{selection.length} câu</span>
                    </h2>
                    {!!selection.length && <div className={b.groups}>
                        {[...groups].map(([name, count]) => (
                            <div key={name}>
                                <span>{name}</span>
                                <b>{count}</b>
                            </div>
                        ))}
                    </div>}
                    <h3>
                        <Zap />
                        Tạo nhanh từ lựa chọn
                    </h3>
                    <button
                        className={b.primary}
                        disabled={!profile || building || !selection.length}
                        data-action-tone="exam"
                        onClick={() => void buildPaper('exam')}
                    >
                        <FileText />
                        {building ? 'Đang tạo đề…' : 'Tạo đề kiểm tra'}
                    </button>
                    <button
                        className={b.outline}
                        disabled={!profile || building || !selection.length}
                        data-action-tone="practice"
                        onClick={() => void buildPaper('practice')}
                    >
                        <Layers />
                        Tạo đề tự luyện
                    </button>
                    <button
                        type="button"
                        className={b.outline}
                        disabled={!profile || building || !selection.length}
                        data-action-tone="homework"
                        onClick={() => void buildPaper('homework')}
                    >
                        <NotebookPen />
                        Tạo bài tập
                    </button>
                    <small>Ghép đề theo thứ tự đã chọn.</small>
                    <button className={b.outline} disabled={building || !folders.ready || !questions.length}
                        onClick={() => setMatrix(true)}><Layers /> Chọn theo ma trận</button>
                    <form className={b.drawForm} noValidate onSubmit={event => {
                        event.preventDefault()
                        drawQuestions()
                    }}>
                        <label>Số câu
                            <input type="number" min={1} max={visible.length} step={1}
                                disabled={building || !!deleting || !visible.length}
                                value={visible.length ? drawCount ?? Math.min(10, visible.length) : ''}
                                aria-invalid={!!drawError}
                                aria-describedby={drawError ? 'question-draw-error' : 'question-draw-limit'}
                                onChange={event => {
                                    setDrawCount(event.target.value)
                                    setDrawError('')
                                }} />
                        </label>
                        <button type="submit" className={b.random} disabled={building || !!deleting || !visible.length}>
                            <Dices />
                            Chọn ngẫu nhiên
                        </button>
                        {drawError ? <small id="question-draw-error" role="alert">{drawError}</small>
                            : <small id="question-draw-limit">{visible.length} câu theo bộ lọc</small>}
                    </form>
                    <button
                        type="button"
                        data-action-tone="clear"
                        disabled={!selection.length || building}
                        onClick={() => {
                            setMatrixVersion(undefined)
                            setSelection([])
                            setBuildError('')
                        }}
                    >
                        <Trash2 />
                        Bỏ chọn tất cả
                    </button>
                    {buildError && <div role="alert" className={b.buildErrors}>
                        <p>{buildError}</p>
                        {!!answerIssues.length && <ul>
                            {answerIssues.map(issue => {
                                const question = questions.find(q => q.id === issue.id)
                                return <li key={issue.id}>
                                    <button type="button" disabled={!question} onClick={() => open(question)}
                                        title={question?.content}>
                                        <span>Câu {issue.position}{question && <> · <QuestionText text={question.content} /></>}</span>
                                    </button>
                                    <small>{issue.reason}</small>
                                </li>
                            })}
                        </ul>}
                    </div>}
                </aside>
            </div>
            {matrix && <MatrixDialog questions={questions} folders={folders} grade={grade}
                close={() => setMatrix(false)} apply={ids => {
                    const byId = new Map(questions.map(question => [question.id, question.version]))
                    setSelection(ids.map(id => ({ id, version: byId.get(id)! })))
                    setMatrixVersion(folders.version)
                    setBuildError('')
                    setAnswerIssues([])
                    setMatrix(false)
                }} />}
            {naming && <TeacherBankDialog title="Đặt tên đề" busy={building} close={() => setNaming(undefined)}>
                <form onSubmit={event => {
                    event.preventDefault()
                    void buildPaper(naming, String(new FormData(event.currentTarget).get('title')).trim())
                }}>
                    <label>Tên đề mới<input name="title" required pattern=".*\S.*" maxLength={255} placeholder="Ví dụ Đề ôn tập học kỳ I" /></label>
                    {buildError && <p role="alert">{buildError}</p>}
                    <div className={b.actions}>
                        <button type="button" disabled={building} onClick={() => setNaming(undefined)}>Hủy</button>
                        <button className={b.primary} disabled={building}>{building ? 'Đang tạo…' : 'Tạo đề · ' + selection.length + ' câu'}</button>
                    </div>
                </form>
            </TeacherBankDialog>}
            {practicePaper && (
                <TeacherPaperTopicsDialog
                    newPractice
                    paper={practicePaper}
                    onClose={() => setPracticePaper(undefined)}
                />
            )}
            {view && (
                <TeacherBankDialog
                    title="Chi tiết câu hỏi"
                    wide
                    close={() => preview(undefined)}
                >
                    <div className={b.questionDetail}>
                        <div className={b.detailTags}>
                            <span>Khối {view.grade}</span>
                            <span>{view.level}</span>
                            <span>{formats[formatOf(view)]}</span>
                        </div>
                        <p className={b.detailKnowledge}>
                            <strong>Kiến thức</strong> {viewKnowledge?.label ?? view.topic}
                             · <strong>Dạng bài</strong> {viewType?.name ?? 'Chưa xếp dạng'}
                        </p>
                        <p className={b.text}><QuestionText text={view.content} /></p>
                        {view.options ? (
                            <div className={b.detailOptions}>
                                {(formatOf(view) === 'true_false' ? statementLabels : optionLabels).map((key, index) => {
                                    const trueFalse = formatOf(view) === 'true_false'
                                    const mark = trueFalse ? view.answer[index] : undefined
                                    const correct = trueFalse ? mark === '1' : key === view.answer
                                    return <div className={b.detailOption} data-correct={correct} data-false={mark === '0'} key={key}>
                                        <b>{key}</b><span><QuestionText text={view.options![key]} /></span>
                                        {trueFalse ? <span className={b.correctLabel}>
                                            {mark === '1' ? 'Đúng' : mark === '0' ? 'Sai' : 'Chưa chọn'}
                                        </span> : correct && <span className={b.correctLabel}>Đáp án đúng</span>}
                                    </div>
                                })}
                                {!view.answer && <p>Chưa có đáp án</p>}
                            </div>
                        ) : (
                            <p className={b.detailAnswer}>
                                <strong>Đáp án</strong> <QuestionText text={view.answer || 'Chưa có đáp án'} />
                            </p>
                        )}
                        {folders.picker([view.id], view.grade)}
                    </div>
                </TeacherBankDialog>
            )}
            <dialog
                ref={modal}
                className={s.dialog}
                aria-labelledby="question-heading"
                onClose={(e) => e.currentTarget.querySelector('form')?.reset()}
            >
                <form key={editing?.id ?? (copy?.id ?? '') + '-copy'} onSubmit={save}>
                    <div className={s.bar}>
                        <h2 id="question-heading">{editing ? 'Chỉnh sửa câu hỏi' : 'Thêm câu hỏi'}</h2>
                        <button type="button" aria-label="Đóng" onClick={() => modal.current?.close()}>
                            <X />
                        </button>
                    </div>
                    <label>
                        Khối
                        <select name="grade" defaultValue={(editing ?? copy)?.grade || grade || '10'}>
                            {[10, 11, 12].map((g) => (
                                <option key={g} value={g}>
                                    Khối {g}
                                </option>
                            ))}
                        </select>
                    </label>
                    <label>
                        Chủ đề
                        <input
                            name="topic"
                            required
                            maxLength={200}
                            pattern=".*\S.*"
                            defaultValue={(editing ?? copy)?.topic}
                        />
                    </label>
                    <label>
                        Mức độ
                        <select name="level" defaultValue={(editing ?? copy)?.level || level || levels[0]}>
                            {levels.map((l) => (
                                <option key={l}>{l}</option>
                            ))}
                        </select>
                    </label>
                    <label>
                        Nội dung câu hỏi
                        <textarea
                            name="content"
                            maxLength={15000}
                            required
                            rows={3}
                            defaultValue={(editing ?? copy)?.content}
                            onChange={(e) =>
                                e.target.setCustomValidity(e.target.value.trim() ? '' : 'Nhập nội dung câu hỏi')
                            }
                        />
                    </label>
                    <label>Hình thức
                        <select value={editFormat} onChange={event => setEditFormat(event.target.value as QuestionFormat)}>
                            {Object.entries(formats).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                        </select>
                    </label>
                    {editFormat === 'multiple_choice' ? <div key={editFormat} className={b.questionOptionsForm}>
                        {optionLabels.map(key => <label key={key}>Phương án {key}
                            <input name={'option-' + key} required maxLength={15000}
                                defaultValue={(editing ?? copy)?.options?.[key]} />
                        </label>)}
                        <label>Đáp án đúng<select name="answer"
                            defaultValue={formatOf(editing ?? copy) === 'multiple_choice' ? (editing ?? copy)?.answer : ''}>
                            <option value="">Chưa chọn</option>
                            {optionLabels.map(key => <option key={key}>{key}</option>)}
                        </select></label>
                    </div> : editFormat === 'true_false' ? <div key={editFormat} className={b.questionOptionsForm}>
                        {statementLabels.map((key, index) => <div className={b.statementFields} key={key}>
                            <label>Ý {key}<input name={'option-' + key} required maxLength={15000}
                                defaultValue={(editing ?? copy)?.options?.[key]} /></label>
                            <label>Kết luận ý {key}<select name={'answer-' + key}
                                defaultValue={formatOf(editing ?? copy) === 'true_false' ? (editing ?? copy)?.answer[index] ?? '-' : '-'}>
                                <option value="-">Chưa chọn</option><option value="1">Đúng</option><option value="0">Sai</option>
                            </select></label>
                        </div>)}
                    </div> : <label key={editFormat}>
                        Đáp án (tùy chọn)
                        <textarea name="answer" maxLength={15000} rows={2}
                            defaultValue={(editing ?? copy)?.options ? '' : (editing ?? copy)?.answer} />
                    </label>}
                    {error && <small role="alert">{error}</small>}
                    <button disabled={saving} className={s.primary}>
                        {saving ? 'Đang lưu…' : 'Lưu câu hỏi'}
                    </button>
                </form>
            </dialog>
        </section>
    )
}


function MatrixDialog({ questions, folders, grade, apply, close }: {
    questions: Question[]
    folders: ReturnType<typeof useTeacherFolders>
    grade: string
    apply: (ids: string[]) => void
    close: () => void
}) {
    const blank = { branch: '', level: '', format: '', count: '1' }
    const [rows, setRows] = useState([blank])
    const [error, setError] = useState('')
    const candidates = questions.filter(q => (!grade || q.grade === grade) && !answerIssue(q))
        .map(q => ({ q, path: folders.ancestors(q.id, q.grade) }))
    const pools = rows.map(row => candidates.filter(({ q, path }) =>
        (!row.branch || path.includes(row.branch)) && (!row.level || q.level === row.level)
        && (!row.format || row.format === formatOf(q))).map(({ q }) => q))
    const total = rows.reduce((sum, row) => sum + Number(row.count), 0)
    function update(index: number, patch: Partial<typeof blank>) {
        setRows(rows.map((row, i) => i === index ? { ...row, ...patch } : row))
        setError('')
    }
    return <TeacherBankDialog wide title="Chọn câu theo ma trận" close={close}>
        <form onSubmit={event => {
            event.preventDefault()
            if (total > 100 || rows.some(row => !Number.isInteger(Number(row.count)) || Number(row.count) < 1)) {
                setError('Mỗi dòng cần ít nhất 1 câu. Tổng không quá 100 câu.')
                return
            }
            const { failed, result } = matchMatrix(rows.map((row, i) => ({
                count: Number(row.count),
                ids: randomQuestions(pools[i], pools[i].length).map(q => q.id),
            })))
            if (failed >= 0) {
                setError(`Dòng ${failed + 1} không đủ câu riêng. Giảm số câu hoặc điều chỉnh các nhóm trùng nhau.`)
                return
            }
            apply(result)
        }}>
            <p className="text-sm text-slate-600">{grade ? 'Khối ' + grade : 'Tất cả khối'} · {candidates.length} câu đủ đáp án.
                Ma trận dùng toàn bộ câu trong khối, độc lập với các bộ lọc khác.</p>
            {rows.map((row, i) => <fieldset className={b.matrixRow} key={i}>
                <legend>Nhóm {i + 1} · {pools[i].length} câu phù hợp</legend>
                <label>Kiến thức<select value={row.branch} onChange={e => update(i, { branch: e.target.value })}>
                    <option value="">Mọi chương, bài và dạng</option>
                    {folders.options.map(node => <option key={node.id} value={node.id}>{node.label}</option>)}
                    {row.branch && !folders.options.some(n => n.id === row.branch) && <option value={row.branch}>Nhánh đã bị xóa</option>}
                </select></label>
                <label>Mức độ<select value={row.level} onChange={e => update(i, { level: e.target.value })}>
                    <option value="">Mọi mức độ</option>
                    {levels.map(value => <option key={value}>{value}</option>)}
                </select></label>
                <label>Hình thức<select value={row.format} onChange={e => update(i, { format: e.target.value })}>
                    <option value="">Mọi hình thức</option>
                    {Object.entries(formats).map(([key, value]) => <option key={key} value={key}>{value}</option>)}
                </select></label>
                <label>Số câu<input type="number" min={1} max={100} required value={row.count} onChange={e => update(i, { count: e.target.value })} /></label>
                <button type="button" aria-label={`Bỏ nhóm ${i + 1}`} disabled={rows.length === 1}
                    onClick={() => { setRows(rows.filter((_, j) => i !== j)); setError('') }}><Trash2 /></button>
            </fieldset>)}
            <button type="button" className={b.outline} disabled={rows.length >= 100}
                onClick={() => { setRows([...rows, blank]); setError('') }}><Plus /> Thêm nhóm</button>
            {error && <p role="alert" className="text-red-700">{error}</p>}
            <div className={b.actions}>
                <button type="button" onClick={close}>Hủy</button>
                <button className={b.primary}>{'Thay lựa chọn bằng ' + total + ' câu'}</button>
            </div>
        </form>
    </TeacherBankDialog>
}
