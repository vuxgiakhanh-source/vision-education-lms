import { useEffect, useState, useRef, type FormEvent } from 'react'
import { isAxiosError } from 'axios'
import { useLiveRevision } from '../../../../lib/useLiveRevision'
import { createPaperFromQuestions, deleteBankQuestion, getQuestions, saveQuestion, type Question } from '../services/teacherQuestionService'
import { useAuthProfile } from '../../../auth/guards/AuthGuard'
import { useRouter } from 'next/navigation'
import { startExamDraft } from '../../exams/drafts/startExamDraft'
import { Plus, Pencil, X, Layers } from 'lucide-react'
import { LearningLibrarySearch } from '../../../../components/LearningLibrarySearch'
import { searchText } from '../../../../lib/text'
import s from '../TeacherMaterials.module.css'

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

export function TeacherQuestionBank() {
    const profile = useAuthProfile()
    const router = useRouter()
    const [questions, setQuestions] = useState<Question[]>([])
    const [grade, setGrade] = useState('')
    const [level, setLevel] = useState('')
    const [topic, setTopic] = useState('')
    const [query, setQuery] = useState('')
    const [editing, setEditing] = useState<Question>()
    const modal = useRef<HTMLDialogElement>(null)
    const newId = useRef('')
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState('')
    const [failed, setFailed] = useState(false)
    const [reload, setReload] = useState(0)
    const [selection, setSelection] = useState<Pick<Question, 'id' | 'version'>[]>([])
    const [building, setBuilding] = useState(false)
    const [deleting, setDeleting] = useState<string>()
    const [buildError, setBuildError] = useState('')
    const creation = useRef<{ signature: string; key: string }>(null)
    const live = useLiveRevision(true, 'questions')
    useEffect(() => {
        const controller = new AbortController()
        getQuestions(controller.signal).then(rows => {
            if (controller.signal.aborted) return
            setQuestions(rows)
            setFailed(false)
        }).catch(() => {
            if (!controller.signal.aborted) setFailed(true)
        })
        return () => controller.abort()
    }, [live, reload])
    const visible = questions.filter(
        (q) =>
            (!grade || q.grade === grade) &&
            (!level || q.level === level) &&
            (!topic || q.topic === topic) &&
            searchText(q.content + ' ' + q.topic).includes(searchText(query)),
    )
    const topics = [...new Set(questions.map(question => question.topic))].sort((first, second) => first.localeCompare(second, 'vi'))
    const availableToDraw = visible.filter(question => question.answer && question.answer.length <= 50)

    function drawQuestions() {
        const max = Math.min(availableToDraw.length, 100)
        const value = window.prompt(`Số câu chọn ngẫu nhiên theo bộ lọc (1–${max})`, String(Math.min(10, max)))
        if (value === null) return
        const count = Number(value)
        if (!Number.isInteger(count) || count <= 0 || count > max) {
            setBuildError(`Nhập số câu từ 1 đến ${max}.`)
            return
        }
        setSelection(randomQuestions(availableToDraw, count))
        setBuildError('')
    }

    async function remove(question: Question) {
        if (deleting || building || !window.confirm('Xóa câu khỏi ngân hàng? Các đề đã tạo vẫn giữ câu này.')) return
        setDeleting(question.id)
        setBuildError('')
        try {
            await deleteBankQuestion(question)
            setSelection(previous => previous.filter(item => item.id !== question.id))
        } catch (reason) {
            setBuildError(isAxiosError(reason) && reason.response?.status === 409
                ? 'Câu hỏi đã thay đổi. Hãy kiểm tra bản mới trước khi xóa.'
                : 'Chưa xác nhận được thao tác xóa.')
        } finally {
            setDeleting(undefined)
            setReload(n => n + 1)
        }
    }
    function open(q?: Question) {
        if (saving) return
        newId.current = crypto.randomUUID()
        setError('')
        setEditing(q)
        modal.current?.showModal()
    }

    async function buildPaper() {
        if (!profile || building || !selection.length) return
        const title = window.prompt('Tên đề mới')
        if (!title?.trim()) return
        const signature = JSON.stringify([title.trim(), selection])
        if (creation.current?.signature !== signature) creation.current = { signature, key: crypto.randomUUID() }
        setBuilding(true)
        setBuildError('')
        try {
            const paper = await createPaperFromQuestions(title.trim(), creation.current.key, selection)
            router.push(startExamDraft(profile.id, paper.paper_id))
        } catch (reason) {
            setBuildError(isAxiosError(reason) && typeof reason.response?.data?.detail === 'string'
                ? reason.response.data.detail : 'Chưa tạo được đề. Kiểm tra các câu đã chọn rồi thử lại.')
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
            answer: value('answer'),
        }
        if (!question.content || !question.topic) return
        setSaving(true)
        try {
            const saved = await saveQuestion(question)
            setQuestions(old => [saved, ...old.filter(q => q.id !== saved.id)])
        } catch (reason) {
            setError(isAxiosError(reason) && reason.response?.status === 409
                ? 'Câu hỏi đã thay đổi. Sao chép nội dung rồi mở lại bản mới.'
                : 'Chưa lưu được câu hỏi. Kiểm tra kết nối rồi thử lại.')
            return
        } finally {
            setSaving(false)
            setReload(n => n + 1)
        }
        setQuery('')
        setGrade('')
        setLevel('')
        modal.current?.close()
    }
    return (
        <section className={s.panel}>
            <div className={s.tools}>
                <LearningLibrarySearch label="Tìm câu hỏi" placeholder="Tìm nội dung, chủ đề..." value={query} onChange={setQuery} />
                <select aria-label="Khối" value={grade} onChange={(e) => setGrade(e.target.value)}>
                    <option value="">Tất cả khối</option>
                    {[10, 11, 12].map((g) => (
                        <option key={g} value={g}>
                            Khối {g}
                        </option>
                    ))}
                </select>
                <select aria-label="Mức độ" value={level} onChange={(e) => setLevel(e.target.value)}>
                    <option value="">Tất cả mức độ</option>
                    {levels.map((l) => (
                        <option key={l}>{l}</option>
                    ))}
                </select>
                <select aria-label="Chủ đề" value={topic} onChange={event => setTopic(event.target.value)}>
                    <option value="">Tất cả chủ đề</option>
                    {topics.map(name => <option key={name}>{name}</option>)}
                </select>
                <button className={s.primary} onClick={() => open()}>
                    <Plus size={18} />
                    Thêm câu hỏi
                </button>
            </div>
            <h2>
                <Layers />
                Danh sách câu hỏi ({visible.length})
            </h2>
            <p className={s.preview}>
                Câu hỏi được lưu riêng trong tài khoản giáo viên.
            </p>
            <p>Chọn theo thứ tự muốn đưa vào đề trả lời ngắn. Đáp án cần dài tối đa 50 ký tự.</p>
            <button type="button" className={s.primary} onClick={buildPaper} disabled={!profile || building || !selection.length}>
                {building ? 'Đang tạo đề…' : `Tạo đề từ ${selection.length} câu đã chọn`}
            </button>{' '}
            <button type="button" disabled={!selection.length || building} onClick={() => setSelection([])}>Bỏ chọn tất cả</button>
            <button type="button" disabled={!availableToDraw.length || building || Boolean(deleting)} onClick={drawQuestions}>Chọn ngẫu nhiên theo bộ lọc</button>
            {buildError && <p role="alert">{buildError}</p>}
            {failed ? <button onClick={() => setReload(n => n + 1)}>Chưa tải được câu hỏi. Thử lại</button> : !visible.length ? (
                <p className={s.empty}>
                    {questions.length
                        ? 'Không tìm thấy câu hỏi phù hợp.'
                        : 'Chưa có câu hỏi. Chọn “Thêm câu hỏi” để bắt đầu.'}
                </p>
            ) : (
                <ul className={s.bankList}>
                    {visible.map((q) => (
                        <li key={q.id}>
                            <div>
                                <label><input type="checkbox"
                                    checked={selection.some(item => item.id === q.id)}
                                    disabled={building || (!selection.some(item => item.id === q.id) &&
                                        (!q.answer || q.answer.length > 50 || selection.length >= 100))}
                                    onChange={event => {
                                        const checked = event.target.checked
                                        setSelection(previous => checked ? [...previous, { id: q.id, version: q.version }]
                                            : previous.filter(item => item.id !== q.id))
                                    }} /> Chọn câu này</label>
                                <small>
                                    Khối {q.grade} · {q.topic} · {q.level}
                                </small>
                                <strong>{q.content}</strong>
                                {q.answer && (
                                    <details>
                                        <summary>Xem đáp án</summary>
                                        {q.answer}
                                    </details>
                                )}
                            </div>
                            <button type="button" disabled={Boolean(deleting) || building} onClick={() => void remove(q)}>
                                {deleting === q.id ? 'Đang xóa…' : 'Xóa'}
                            </button>
                            <button onClick={() => open(q)}>
                                <Pencil size={16} />
                                Chỉnh sửa
                            </button>
                        </li>
                    ))}
                </ul>
            )}
            <dialog
                ref={modal}
                className={s.dialog}
                aria-labelledby="question-heading"
                onClose={(e) => e.currentTarget.querySelector('form')?.reset()}
            >
                <form key={editing?.id ?? 'new'} onSubmit={save}>
                    <div className={s.bar}>
                        <h2 id="question-heading">{editing ? 'Chỉnh sửa câu hỏi' : 'Thêm câu hỏi'}</h2>
                        <button type="button" aria-label="Đóng" onClick={() => modal.current?.close()}>
                            <X />
                        </button>
                    </div>
                    <label>
                        Khối
                        <select name="grade" defaultValue={editing?.grade || grade || '10'}>
                            {[10, 11, 12].map((g) => (
                                <option key={g} value={g}>
                                    Khối {g}
                                </option>
                            ))}
                        </select>
                    </label>
                    <label>
                        Chủ đề
                        <input name="topic" required maxLength={200} pattern=".*\S.*" defaultValue={editing?.topic} />
                    </label>
                    <label>
                        Mức độ
                        <select name="level" defaultValue={editing?.level || level || levels[0]}>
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
                            defaultValue={editing?.content}
                            onChange={(e) =>
                                e.target.setCustomValidity(e.target.value.trim() ? '' : 'Nhập nội dung câu hỏi')
                            }
                        />
                    </label>
                    <label>
                        Đáp án (tùy chọn)
                        <textarea name="answer" maxLength={15000} rows={2} defaultValue={editing?.answer} />
                    </label>
                    {error && <small role="alert">{error}</small>}
                    <button disabled={saving} className={s.primary}>{saving ? 'Đang lưu…' : 'Lưu câu hỏi'}</button>
                </form>
            </dialog>
        </section>
    )
}
