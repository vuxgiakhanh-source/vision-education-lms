import { dialogFooter, primaryButton, secondaryButton } from '../../../../components/buttonClasses'
import { BookOpenCheck } from 'lucide-react'
import { DialogHead } from '../../../../components/DialogHead'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { isAxiosError } from 'axios'
import { authenticatedApi } from '../../../auth/session/authenticatedApi'
import s from '../../materials/teacherMaterialsClasses'

type Settings = { grade: number | null; difficulties: Record<string, string> }
type PaperTopics = { practice: Settings; question_ids: string[]; topics: Record<string, string> }

export function TeacherPaperTopicsDialog({ paper, onClose, newPractice = false }: {
    newPractice?: boolean
    paper: { paper_id: number; title: string }; onClose: () => void
}) {
    const path = '/teacher/exams/papers/' + paper.paper_id + '/topics'
    const dialog = useRef<HTMLDialogElement>(null)
    const [initial, setInitial] = useState<PaperTopics>()
    const [error, setError] = useState('')
    const [saving, setSaving] = useState(false)

    useEffect(() => {
        dialog.current?.showModal()
        const controller = new AbortController()
        authenticatedApi.get<PaperTopics>(path, { signal: controller.signal }).then(response => {
            if (!controller.signal.aborted) setInitial(response.data)
        }).catch(() => {
            if (!controller.signal.aborted) setError('Chưa tải được danh sách câu hỏi. Đóng rồi mở lại đề để thử.')
        })
        return () => controller.abort()
    }, [path])

    async function save(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (!initial || saving) return
        const form = new FormData(event.currentTarget)
        const topics: Record<string, string> = {}
        const difficulties: Record<string, string> = {}
        for (const id of initial.question_ids) {
            topics[id] = String(form.get('topic-' + id) ?? '')
            const level = form.get('level-' + id)
            if (level) difficulties[id] = String(level)
        }
        const grade = form.get('grade')
        const practice = { grade: grade ? Number(grade) : null, difficulties }
        setSaving(true)
        setError('')
        try {
            await authenticatedApi.put(path, { topics, previous_topics: initial.topics,
                practice, previous_practice: initial.practice })
            dialog.current?.close()
        } catch (reason) {
            setError(isAxiosError(reason) && reason.response?.status === 409
                ? 'Thiết lập đã thay đổi ở nơi khác. Sao chép phần đang sửa rồi mở lại đề.'
                : 'Chưa lưu được thiết lập. Kiểm tra lại nội dung hoặc thử lại.')
        } finally {
            setSaving(false)
        }
    }

    return <dialog ref={dialog} className={s.dialog} onClose={onClose} aria-labelledby="paper-topics-title">
        <form onSubmit={save}>
            <DialogHead icon={BookOpenCheck} title={`Tự luyện · ${paper.title}`} id="paper-topics-title" flush />
            {initial && <>
                <label>Học sinh được luyện đề
                    <select name="grade" required={newPractice} defaultValue={initial.practice.grade ?? ''} disabled={saving}>
                        {newPractice ? <option value="" disabled>Chọn khối để mở đề</option>
                            : <option value="">Tự động theo khối đã thi và có kết quả</option>}
                        {[10, 11, 12].map(grade => <option key={grade} value={grade}>Chỉ khối {grade} · kể cả đề chưa thi</option>)}
                        <option value="0">Ẩn với tất cả học sinh</option>
                    </select>
                </label>
                {newPractice && <small>Đề đã lưu trong Kho đề thi. Chọn khối và lưu thiết lập để học sinh có thể luyện.</small>}
                <small>Đề tự ẩn khi còn kỳ thi nháp hoặc chưa hoàn tất. Đổi khối hoặc ẩn đề có thể đóng lượt đang làm.</small>
                <h3 className="font-bold">Phân loại câu hỏi</h3>
                <small>Gắn chuyên đề và độ khó để học sinh có thể chọn câu luyện ngẫu nhiên.</small>
            </>}
            {!initial && !error && <p role="status">Đang tải câu hỏi…</p>}
            {initial?.question_ids.map(id => <div key={id} className="grid gap-2 sm:grid-cols-[1fr_8rem]">
                <label>Câu {id}
                    <input name={'topic-' + id} placeholder="Chuyên đề" maxLength={100} defaultValue={initial.topics[id] ?? ''} disabled={saving} />
                </label>
                <label>Độ khó
                    <select name={'level-' + id} defaultValue={initial.practice.difficulties[id] ?? ''} disabled={saving}>
                        <option value="">Chưa gắn</option>
                        {['Nhận biết', 'Thông hiểu', 'Vận dụng', 'Vận dụng cao'].map(level => <option key={level}>{level}</option>)}
                    </select>
                </label>
            </div>)}
            {error && <p role="alert">{error}</p>}
            <div className={dialogFooter}>
                <button type="button" className={secondaryButton} onClick={() => dialog.current?.close()}>{initial ? 'Hủy' : 'Đóng'}</button>
                {initial && <button className={primaryButton} disabled={saving}>{saving ? 'Đang lưu…' : 'Lưu thiết lập'}</button>}
            </div>
        </form>
    </dialog>
}
