import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ClipboardList, CalendarPlus, Search } from 'lucide-react'
import { useAuthProfile } from '../../../auth/guards/AuthGuard'
import { searchText } from '../../../../lib/text'
import { listExamBankChoices, type ExamBankChoice } from '../../exams/exam_bank/services/examBankService'
import { startExamDraft } from '../../exams/drafts/startExamDraft'
import s from '../TeacherMaterials.module.css'

export function TeacherPaperBank() {
    const profile = useAuthProfile()
    const router = useRouter()
    const [query, setQuery] = useState('')
    const [papers, setPapers] = useState<ExamBankChoice[] | 'loading' | 'error'>('loading')
    const [revision, setRevision] = useState(0)
    const [starting, setStarting] = useState(false)
    useEffect(() => {
        const controller = new AbortController()
        listExamBankChoices(controller.signal)
            .then((data) => {
                if (!controller.signal.aborted) setPapers(data)
            })
            .catch(() => {
                if (!controller.signal.aborted) setPapers('error')
            })
        return () => controller.abort()
    }, [revision])
    const visible = Array.isArray(papers)
        ? papers.filter((p) => searchText(p.title + ' ' + p.paper_id).includes(searchText(query)))
        : []
    return (
        <section className={s.panel}>
            <div className={s.tools}>
                <label>
                    <Search size={18} />
                    <input
                        type="search"
                        aria-label="Tìm đề thi"
                        placeholder="Tìm theo tên hoặc mã đề..."
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                    />
                </label>
            </div>
            <h2>
                <ClipboardList />
                Đề thi đã lưu {Array.isArray(papers) && '(' + visible.length + ')'}
            </h2>
            {papers === 'loading' ? (
                <p className={s.empty} role="status">
                    Đang tải đề thi…
                </p>
            ) : papers === 'error' ? (
                <div className={s.empty} role="alert">
                    Chưa tải được kho đề.{' '}
                    <button
                        className={s.retry}
                        onClick={() => {
                            setPapers('loading')
                            setRevision(revision + 1)
                        }}
                    >
                        Thử lại
                    </button>
                </div>
            ) : !visible.length ? (
                <p className={s.empty}>
                    {papers.length
                        ? 'Không tìm thấy đề phù hợp.'
                        : 'Chưa có đề trong kho. Khi tạo kỳ thi, chọn lưu đề vào kho để dùng lại.'}
                </p>
            ) : (
                <ul className={s.bankList}>
                    {visible.map((p) => (
                        <li key={p.paper_id}>
                            <div>
                                <small>Mã đề {p.paper_id}</small>
                                <strong>{p.title}</strong>
                            </div>
                            <button
                                disabled={!profile || starting}
                                onClick={() => {
                                    if (!profile || starting) return
                                    setStarting(true)
                                    router.push(startExamDraft(profile.id, p.paper_id))
                                }}
                            >
                                <CalendarPlus size={17} />
                                Tạo kỳ thi
                            </button>
                        </li>
                    ))}
                </ul>
            )}
        </section>
    )
}
