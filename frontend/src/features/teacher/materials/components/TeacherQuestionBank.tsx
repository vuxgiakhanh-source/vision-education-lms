import { dialogFooter, primaryButton, secondaryButton } from '../../../../components/buttonClasses'
import { DialogHead } from '../../../../components/DialogHead'
import { RetryButton } from '../../../../components/RetryButton'
import { randomUuid } from '../../../../lib/randomUuid'
import { useInputDialog } from '../../../../components/useInputDialog'
import { splitQuestionEdit } from '../../../../components/exams/ExamQuestionText'
import { MathFormula } from '../../../../lib/math'
import { KnowledgeFilter } from '../../../../components/KnowledgeFilter'
import { useTeacherFolders } from './TeacherFolders'
import { useState, useRef, type FormEvent } from 'react'
import { isAxiosError } from 'axios'
import { useTeacherQuestions } from './useTeacherQuestions'
import {
    createPaperFromQuestions,
    deleteBankQuestion,
    saveQuestion,
    type Question,
} from '../services/teacherQuestionService'
import { useAuthProfile } from '../../../auth/guards/AuthGuard'
import { useRouter } from 'next/navigation'
import { TeacherPaperTopicsDialog } from '../../exams/paper_topics/TeacherPaperTopicsDialog'
import { startExamDraft } from '../../exams/drafts/startExamDraft'
import { Plus, Pencil, Layers, ChartNoAxesColumn, Dices, Eye, FileText, Folder, GraduationCap, NotebookPen, ListChecks, Trash2, Zap, CircleHelp } from 'lucide-react'
import {
    TeacherBankDialog,
    TeacherBankFilter,
    TeacherBankSearch,
} from './TeacherBankLayout'
import { TeacherQuestionMenu } from './TeacherQuestionMenu'
import { TeacherQuestionPlacement } from './TeacherQuestionPlacement'
import { TeacherQuestionMatrixDialog } from './TeacherQuestionMatrixDialog'
import { answerIssue, answerText, formatOf, formats, levels, randomQuestions, type QuestionFormat } from './questionSelection'
import b from './teacherBankClasses'
import { searchText } from '../../../../lib/text'
import s from '../teacherMaterialsClasses'

function QuestionText({ text }: { text: string }) {
    const { parts } = splitQuestionEdit(text.normalize('NFC'), [])
    return <>{parts.map((part, index) =>
        typeof part === 'string' ? part : 'latex' in part ? <MathFormula key={index} latex={part.latex} /> : null,
    )}</>
}

const optionLabels = ['A', 'B', 'C', 'D'] as const
const statementLabels = ['a', 'b', 'c', 'd'] as const
type BuildKind = 'exam' | 'practice' | 'homework'

export function TeacherQuestionBank() {
    const { confirmAction, inputDialog } = useInputDialog()
    const profile = useAuthProfile()
    const router = useRouter()
    const { questions, failed, rememberSaved, refresh } = useTeacherQuestions()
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
    // Mỗi lần mở hộp là một biểu mẫu mới. Lưu xong câu mà chưa xếp được vào cây thì giữ nguyên nội dung đang nhập.
    const [formKey, setFormKey] = useState('')
    const [editGrade, setEditGrade] = useState('10')
    const [placement, setPlacement] = useState('')
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState('')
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
    const visible = questions.filter(
        (q) =>
            (!grade || q.grade === grade) &&
            (!(activeBranch || activeChapter) || folders.ancestors(q.id, q.grade).includes(activeBranch || activeChapter)) &&
            (!level || q.level === level) &&
            (!formatFilter || formats[formatOf(q)] === formatFilter) &&
            searchText(q.id + ' ' + q.content + ' ' + q.topic).includes(searchText(query)),
    )
    const filterKey = JSON.stringify([grade, activeChapter, activeBranch, level, formatFilter, query])
    // Chỉ xem câu đã chọn. Đổi bộ lọc là tự về danh sách theo bộ lọc.
    const [selectedView, setSelectedView] = useState('')
    const showSelected = selectedView === filterKey && selection.length > 0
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
        setSelectedView(filterKey)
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
            refresh()
        }
    }
    function open(q?: Question, copying = false) {
        if (saving) return
        newId.current = randomUuid()
        setError('')
        setEditFormat(formatOf(q))
        const nextGrade = q?.grade ?? (grade || '10')
        setFormKey(newId.current)
        setEditGrade(nextGrade)
        setPlacement(q ? folders.ancestors(q.id, q.grade).at(-1) ?? '' : activeBranch || activeChapter)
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
        if (creation.current?.signature !== signature) creation.current = { signature, key: randomUuid() }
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
        // Tên bài (hoặc chương) đi kèm câu để đề ghép vẫn ghi đúng kiến thức.
        const node = folders.all.find(item => item.id === placement && item.grade === editGrade)
        const place = node?.kind === 'type' ? folders.all.find(item => item.id === node.parent) : node
        const topic = place?.name ?? (editing ?? copy)?.topic ?? ''
        if (!topic) {
            setError('Chọn chương cho câu hỏi.')
            return
        }
        const question = {
            id: editing?.id ?? newId.current,
            version: editing?.version ?? 0,
            grade: editGrade,
            topic,
            level: value('level'),
            content: value('content'),
            options: editFormat === 'short_answer' ? null : Object.fromEntries(
                (editFormat === 'true_false' ? statementLabels : optionLabels).map(key => [key, value('option-' + key)]),
            ),
            answer: editFormat === 'true_false'
                ? statementLabels.map(key => value('answer-' + key) || '-').join('')
                : value('answer'),
        }
        if (!question.content) return
        if (question.options && Object.values(question.options).some(text => !text)) {
            setError(editFormat === 'true_false' ? 'Nhập đủ bốn ý.' : 'Nhập đủ bốn phương án.')
            return
        }
        setError('')
        setSaving(true)
        try {
            const saved = await saveQuestion(question)
            rememberSaved(saved)
            // Từ đây câu đã có trên máy chủ: bấm Lưu lại là sửa câu này, không tạo câu thứ hai.
            setEditing(saved)
            setAnswerIssues([])
            setBuildError('')
            setSelection((old) =>
                old.map(item => item.id === saved.id ? { id: saved.id, version: saved.version } : item),
            )
            if (node && !await folders.assign(saved.id, node.id)) {
                setError('Câu hỏi đã lưu nhưng chưa xếp được vào chương. Bấm Lưu câu hỏi để thử lại.')
                return
            }
        } catch (reason) {
            setError(
                isAxiosError(reason) && reason.response?.status === 409
                    ? 'Câu hỏi đã thay đổi. Sao chép nội dung rồi mở lại bản mới.'
                    : 'Chưa lưu được câu hỏi. Kiểm tra kết nối rồi thử lại.',
            )
            return
        } finally {
            setSaving(false)
            refresh()
        }
        // Mã trùng `newId` là câu vừa thêm trong lần mở hộp này, kể cả khi phải bấm Lưu hai lần.
        if (question.id === newId.current) {
            // Mở đúng chương vừa thêm để cô thấy ngay câu mới.
            setGrade(editGrade)
            setChapter(node ? node.ancestorIds[0] ?? node.id : '')
            setBranch(node && node.depth > 1 ? node.id : '')
            setQuery('')
            setLevel('')
            setFormatFilter('')
            setDrawCount(null)
        }
        modal.current?.close()
    }
    const [view, preview] = useState<Question>()
    const [copy, duplicate] = useState<Question>()
    const source = editing ?? copy
    const selected = new Set(selection.map((q) => q.id))
    const byQuestion = new Map(questions.map(q => [q.id, q]))
    const chosen = selection.flatMap(({ id }) => byQuestion.get(id) ?? [])
    // Câu đã chọn hiện theo thứ tự sẽ vào đề.
    const rows = showSelected ? chosen : [...visible].sort((a, z) => a.id.localeCompare(z.id))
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
                <TeacherBankSearch placeholder="Tìm câu hỏi…" query={query} change={value => { setQuery(value); setDrawCount(null); setDrawError('') }} />
                <TeacherBankFilter
                    icon={GraduationCap}
                    label="Mọi khối"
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
                    <KnowledgeFilter label="Bài / Dạng" searchLabel="Tìm bài hoặc dạng" clearLabel="Mọi bài và dạng"
                        options={branchOptions} value={activeBranch} change={id => { setBranch(id); setDrawCount(null); setDrawError('') }}
                        groups={chapterGroups.map(node => ({ id: node.id, label: node.label }))} />
                    {folders.control}
                </div>
                <TeacherBankFilter
                    icon={ChartNoAxesColumn}
                    label="Mọi mức độ"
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
                            {showSelected ? 'Câu đã chọn' : 'Danh sách câu hỏi'} ({rows.length})
                        </h2>
                        <div className={b.actions}>
                            {selection.length > 0 && <button type="button" aria-pressed={showSelected}
                                className="flex min-h-9 w-auto! cursor-pointer items-center gap-1.5 rounded-[.6rem] bg-[#eaf2ff]! px-3! text-[#0756ca]! hover:bg-[#dbe8ff]!"
                                onClick={() => setSelectedView(showSelected ? '' : filterKey)}>
                                <ListChecks aria-hidden="true" />
                                {showSelected ? 'Xem tất cả câu' : `Chỉ xem ${selection.length} câu đã chọn`}
                            </button>}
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
                        <p role="alert">Chưa tải được câu hỏi. <RetryButton onClick={refresh} /></p>
                    ) : !rows.length ? (
                        <p className={b.empty}>
                            {questions.length
                                ? 'Không tìm thấy câu hỏi phù hợp.'
                                : 'Chưa có câu hỏi. Chọn “Thêm câu hỏi” để bắt đầu.'}
                        </p>
                    ) : (
                        <div className={b.wrap} role="region" aria-labelledby="question-list-heading" tabIndex={0}
                            key={filterKey + showSelected}>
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
                                                <span className={b.answer} title={answerText(q)}>
                                                    {answerText(q)}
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
                                                    <TeacherQuestionMenu disabled={building} deleting={!!deleting}
                                                        edit={() => open(q)} copy={() => open(q, true)} remove={() => void remove(q)} />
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
                    {selection.length ? <>
                        <h3>
                            <Zap />
                            Tạo nhanh từ lựa chọn
                        </h3>
                        <button
                            className={b.primary}
                            disabled={!profile || building}
                            data-action-tone="exam"
                            onClick={() => void buildPaper('exam')}
                        >
                            <FileText />
                            {building ? 'Đang tạo đề…' : 'Tạo đề kiểm tra'}
                        </button>
                        <button
                            className={b.outline}
                            disabled={!profile || building}
                            data-action-tone="practice"
                            onClick={() => void buildPaper('practice')}
                        >
                            <Layers />
                            Tạo đề tự luyện
                        </button>
                        <button
                            type="button"
                            className={b.outline}
                            disabled={!profile || building}
                            data-action-tone="homework"
                            onClick={() => void buildPaper('homework')}
                        >
                            <NotebookPen />
                            Tạo bài tập
                        </button>
                        <small>Ghép đề theo thứ tự đã chọn.</small>
                    </> : <p>Tích câu trong danh sách để tạo đề, hoặc để hệ thống chọn giúp:</p>}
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
                    {!!selection.length && <button
                        type="button"
                        data-action-tone="clear"
                        disabled={building}
                        onClick={() => {
                            setMatrixVersion(undefined)
                            setSelection([])
                            setBuildError('')
                        }}
                    >
                        <Trash2 />
                        Bỏ chọn tất cả
                    </button>}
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
            {matrix && <TeacherQuestionMatrixDialog questions={questions} folders={folders} grade={grade}
                close={() => setMatrix(false)} apply={ids => {
                    const byId = new Map(questions.map(question => [question.id, question.version]))
                    setSelection(ids.map(id => ({ id, version: byId.get(id)! })))
                    setMatrixVersion(folders.version)
                    setSelectedView(filterKey)
                    setBuildError('')
                    setAnswerIssues([])
                    setMatrix(false)
                }} />}
            {naming && <TeacherBankDialog icon={Pencil} title="Đặt tên đề" busy={building} close={() => setNaming(undefined)}>
                <form onSubmit={event => {
                    event.preventDefault()
                    void buildPaper(naming, String(new FormData(event.currentTarget).get('title')).trim())
                }}>
                    <label>Tên đề mới<input name="title" required pattern=".*\S.*" maxLength={255} placeholder="Ví dụ Đề ôn tập cuối tuần" /></label>
                    {buildError && <p role="alert">{buildError}</p>}
                    <div className={dialogFooter}>
                        <button className={secondaryButton} type="button" disabled={building} onClick={() => setNaming(undefined)}>Hủy</button>
                        <button className={primaryButton} disabled={building}>{building ? 'Đang tạo…' : 'Tạo đề · ' + selection.length + ' câu'}</button>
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
                    icon={CircleHelp}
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
                <form key={formKey} onSubmit={save}>
                    <DialogHead icon={CircleHelp} title={editing ? 'Chỉnh sửa câu hỏi' : 'Thêm câu hỏi'} id="question-heading" flush />
                    <label>
                        Khối
                        <select value={editGrade} onChange={event => {
                            setEditGrade(event.target.value)
                            setPlacement('')
                        }}>
                            {[10, 11, 12].map((g) => (
                                <option key={g} value={g}>
                                    Khối {g}
                                </option>
                            ))}
                        </select>
                    </label>
                    <TeacherQuestionPlacement folders={folders} grade={editGrade} value={placement} change={setPlacement}
                        oldTopic={source?.grade === editGrade && !folders.ancestors(source.id, source.grade).length ? source.topic : undefined} />
                    <label>
                        Mức độ
                        <select name="level" defaultValue={source?.level || level || levels[0]}>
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
                            defaultValue={source?.content}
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
                                defaultValue={source?.options?.[key]} />
                        </label>)}
                        <label>Đáp án đúng<select name="answer"
                            defaultValue={formatOf(source) === 'multiple_choice' ? source?.answer : ''}>
                            <option value="">Chưa chọn</option>
                            {optionLabels.map(key => <option key={key}>{key}</option>)}
                        </select></label>
                    </div> : editFormat === 'true_false' ? <div key={editFormat} className={b.questionOptionsForm}>
                        {statementLabels.map((key, index) => <div className={b.statementFields} key={key}>
                            <label>Ý {key}<input name={'option-' + key} required maxLength={15000}
                                defaultValue={source?.options?.[key]} /></label>
                            <label>Kết luận ý {key}<select name={'answer-' + key}
                                defaultValue={formatOf(source) === 'true_false' ? source?.answer[index] ?? '-' : '-'}>
                                <option value="-">Chưa chọn</option><option value="1">Đúng</option><option value="0">Sai</option>
                            </select></label>
                        </div>)}
                    </div> : <label key={editFormat}>
                        Đáp án (tùy chọn)
                        <textarea name="answer" maxLength={15000} rows={2}
                            defaultValue={source?.options ? '' : source?.answer} />
                    </label>}
                    <div className="sticky bottom-0 grid gap-2 bg-white py-2">
                        {error && <small role="alert">{error}</small>}
                        <div className={dialogFooter}>
                            <button type="button" className={secondaryButton} disabled={saving} onClick={() => modal.current?.close()}>Hủy</button>
                            <button disabled={saving} className={primaryButton}>{saving ? 'Đang lưu…' : 'Lưu câu hỏi'}</button>
                        </div>
                    </div>
                </form>
            </dialog>
        </section>
    )
}
