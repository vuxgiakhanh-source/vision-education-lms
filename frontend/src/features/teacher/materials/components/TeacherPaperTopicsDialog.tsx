import { useEffect, useRef, useState, type FormEvent } from 'react'
import { isAxiosError } from 'axios'
import { authenticatedApi } from '../../../auth/session/authenticatedApi'
import type { ExamBankChoice } from '../../exams/exam_bank/services/examBankService'
import s from '../TeacherMaterials.module.css'

type PaperTopics = { question_ids: string[]; topics: Record<string, string> }

export function TeacherPaperTopicsDialog({ paper, onClose }: { paper: ExamBankChoice; onClose: () => void }) {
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
        const topics = Object.fromEntries(new FormData(event.currentTarget))
        setSaving(true)
        setError('')
        try {
            await authenticatedApi.put(path, { topics, previous_topics: initial.topics })
            dialog.current?.close()
        } catch (reason) {
            setError(isAxiosError(reason) && reason.response?.status === 409
                ? 'Nhãn đã thay đổi ở nơi khác. Sao chép phần đang sửa rồi mở lại đề.'
                : 'Chưa lưu được chủ đề. Kiểm tra lại nội dung hoặc thử lại.')
        } finally {
            setSaving(false)
        }
    }

    return <dialog ref={dialog} className={s.dialog} onClose={onClose} aria-labelledby="paper-topics-title">
        <form onSubmit={save}>
            <h2 id="paper-topics-title">Gắn chủ đề cho {paper.title}</h2>
            <p>Bỏ trống các câu chưa có chủ đề.</p>
            {!initial && !error && <p role="status">Đang tải câu hỏi…</p>}
            {initial?.question_ids.map(id => <label key={id}>Câu {id}
                <input name={id} maxLength={100} defaultValue={initial.topics[id] ?? ''} disabled={saving} />
            </label>)}
            {error && <p role="alert">{error}</p>}
            <button type="button" onClick={() => dialog.current?.close()}>Đóng</button>
            {initial && <button className={s.primary} disabled={saving}>{saving ? 'Đang lưu…' : 'Lưu chủ đề'}</button>}
        </form>
    </dialog>
}
