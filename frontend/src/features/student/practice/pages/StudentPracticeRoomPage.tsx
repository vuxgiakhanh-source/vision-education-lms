'use client'

import { useInputDialog } from '../../../../components/useInputDialog'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useState } from 'react'
import { useLiveRevision } from '../../../../lib/useLiveRevision'
import * as ui from '../../../../components/exams/studentExamClasses'
import { StudentPracticeAttempt } from '../components/StudentPracticeAttempt'
import { StudentPracticeResult } from '../components/StudentPracticeResult'
import { getStudentPracticeAttempt, practiceError, startStudentPractice } from '../services/studentPracticeService'
import type { PracticeAttemptState } from '../types/studentPracticeTypes'

type View = PracticeAttemptState | 'loading' | 'not-found' | 'paper-closed' | 'failed'

// Hộp báo lỗi giữa trang: chữ phụ màu nhạt, các nút canh giữa.
const practiceMessage = 'max-w-[34rem] [&_p]:mt-[.6rem] [&_p]:mb-[1rem] [&_p]:text-[#536b8d] [&>div]:flex [&>div]:flex-wrap [&>div]:justify-center [&>div]:gap-[.5rem]'

const paperClosedText = 'Đề này đang tạm đóng vì cô đang dùng cho một kỳ thi. Em quay lại luyện sau khi kỳ thi kết thúc và cô công bố điểm nhé.'

function Message({ title, text, onRetry, retrying, retryLabel = 'Thử lại', error }: {
    title: string; text: string; onRetry?: () => void; retrying?: boolean; retryLabel?: string; error?: string
}) {
    return (
        <section className={`${ui.receipt} ${practiceMessage}`} role="alert">
            <h2>{title}</h2>
            <p>{text}</p>
            {error && <p>{error}</p>}
            <div>
                {onRetry && <button type="button" className={ui.primary} disabled={retrying} onClick={onRetry}>{retrying ? 'Đang mở…' : retryLabel}</button>}
                <Link href="/student-practice" className={ui.secondary}>Về Tự luyện</Link>
            </div>
        </section>
    )
}

export function StudentPracticeRoomPage({ attemptId }: { attemptId: number }) {
    const router = useRouter()
    const { ask, inputDialog } = useInputDialog()
    const [view, setView] = useState<View>('loading')
    const [revision, setRevision] = useState(0)
    const [retrying, setRetrying] = useState(false)
    const [retryError, setRetryError] = useState('')
    const active = typeof view === 'object' && view.status === 'in_progress'
    const live = useLiveRevision(!active, 'practice', 'exams', 'class_catalog', 'personal')

    useEffect(() => {
        if (active) return
        const controller = new AbortController()
        getStudentPracticeAttempt(attemptId, controller.signal).then(state => {
            if (!controller.signal.aborted) setView(state)
        }).catch(reason => {
            if (controller.signal.aborted) return
            const { status, detail } = practiceError(reason)
            if (status === 404) setView('not-found')
            else if (status === 410 && detail.code === 'practice_paper_closed') setView('paper-closed')
            else setView(previous => typeof previous === 'object' ? previous : 'failed')
        })
        return () => controller.abort()
    }, [active, attemptId, revision, live])

    const showPaperClosed = useCallback(() => setView('paper-closed'), [])

    /** Lượt mới cho cùng đề; máy chủ trả lượt đang làm nếu em đã mở ở tab khác. */
    async function retry(paperId: number) {
        let duration = typeof view === 'object' ? view.duration_minutes : undefined
        if (typeof view === 'object' && view.personal) {
            const input = await ask({ title: 'Luyện lại đề', label: 'Thời lượng (1–1440 phút)', initial: String(view.duration_minutes), max: 1440, submit: 'Bắt đầu luyện' })
            if (input === null) return
            duration = Number(input)
            if (!Number.isInteger(duration) || duration < 1 || duration > 1440) {
                setRetryError('Nhập số phút nguyên từ 1 đến 1440.')
                return
            }
        }
        setRetrying(true)
        setRetryError('')
        try {
            const next = await startStudentPractice(paperId, duration)
            router.push(`/student-practice/attempts/${next.attempt_id}`)
        } catch (reason) {
            const { status } = practiceError(reason)
            if (status === 404) setView('paper-closed')
            else setRetryError('Chưa mở được lượt mới. Kiểm tra mạng rồi thử lại.')
            setRetrying(false)
        }
    }

    if (view === 'loading') return <p role="status">Đang mở phòng luyện…</p>
    if (view === 'not-found') return <Message title="Không tìm thấy lượt luyện" text="Lượt luyện này không tồn tại hoặc không phải của em." />
    if (view === 'paper-closed') return <Message title="Đề tạm đóng" text={paperClosedText} />
    if (view === 'failed') return <Message title="Chưa mở được phòng luyện" text="Kiểm tra kết nối mạng rồi thử lại."
        onRetry={() => { setView('loading'); setRevision(value => value + 1) }} />
    if (view.status === 'in_progress') {
        return <StudentPracticeAttempt key={view.attempt_id} initial={view} onFinished={setView} onPaperClosed={showPaperClosed} />
    }
    if (view.result) {
        return <>{inputDialog}<StudentPracticeResult state={{ ...view, result: view.result }} retrying={retrying} retryError={retryError}
            onRetry={() => void retry(view.paper_id)} onKeySaved={() => setRevision(value => value + 1)} /></>
    }
    return <>{inputDialog}<Message title="Lượt luyện đã bị hủy" text="Đề từng tạm đóng trong lúc em làm nên lượt này không được chấm. Em có thể làm lại đề."
        onRetry={() => void retry(view.paper_id)} retrying={retrying} retryLabel="Làm lại" error={retryError} /></>
}
