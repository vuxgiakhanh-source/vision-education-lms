import { useState, useRef, type FormEvent } from 'react'
import { Search, Plus, Pencil, X, Layers } from 'lucide-react'
import { searchText } from '../../../../lib/text'
import s from '../TeacherMaterials.module.css'

const levels = ['Nhận biết', 'Thông hiểu', 'Vận dụng', 'Vận dụng cao']
type Question = { id: string; grade: string; topic: string; level: string; content: string; answer: string }
export function TeacherQuestionBank() {
    const [questions, setQuestions] = useState<Question[]>([])
    const [grade, setGrade] = useState('')
    const [level, setLevel] = useState('')
    const [query, setQuery] = useState('')
    const [editing, setEditing] = useState<Question>()
    const modal = useRef<HTMLDialogElement>(null)
    const visible = questions.filter(
        (q) =>
            (!grade || q.grade === grade) &&
            (!level || q.level === level) &&
            searchText(q.content + ' ' + q.topic).includes(searchText(query)),
    )
    function open(q?: Question) {
        setEditing(q)
        modal.current?.showModal()
    }
    function save(e: FormEvent<HTMLFormElement>) {
        e.preventDefault()
        const data = new FormData(e.currentTarget)
        const value = (key: string) => String(data.get(key) ?? '').trim()
        const question = {
            id: editing?.id ?? crypto.randomUUID(),
            grade: value('grade'),
            topic: value('topic'),
            level: value('level'),
            content: value('content'),
            answer: value('answer'),
        }
        if (!question.content || !question.topic) return
        setQuestions((old) => (editing ? old.map((q) => (q.id === editing.id ? question : q)) : [question, ...old]))
        setQuery('')
        setGrade('')
        setLevel('')
        modal.current?.close()
    }
    return (
        <section className={s.panel}>
            <div className={s.tools}>
                <label>
                    <Search size={18} />
                    <input
                        type="search"
                        aria-label="Tìm câu hỏi"
                        placeholder="Tìm nội dung, chủ đề..."
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                    />
                </label>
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
                Bản xem thử · Câu hỏi chỉ giữ khi đang ở trang Tài liệu và chưa được gửi cho học sinh.
            </p>
            {!visible.length ? (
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
                        <input name="topic" required pattern=".*\S.*" defaultValue={editing?.topic} />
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
                        <textarea name="answer" rows={2} defaultValue={editing?.answer} />
                    </label>
                    <small>Bản xem thử sẽ mất khi tải lại hoặc rời trang Tài liệu.</small>
                    <button className={s.primary}>Lưu câu hỏi</button>
                </form>
            </dialog>
        </section>
    )
}
