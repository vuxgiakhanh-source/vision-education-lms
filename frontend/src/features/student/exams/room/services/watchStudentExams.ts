import type { StudentExam } from '../types/studentExamRoomTypes'
import { listStudentExams } from './studentExamRoomService'

/** all: màn Phòng thi, hỏi liên tục. assigned: mọi bài được giao, homework: riêng bài tập; cả hai hỏi mỗi phút. */
export function watchStudentExams(
    scope: 'homework' | 'assigned' | 'all',
    onData: (items: StudentExam[]) => void,
    onError: () => void,
) {
    let request: AbortController | undefined
    let timer: number | undefined

    async function refresh() {
        window.clearTimeout(timer)
        request?.abort()
        if (document.hidden) return
        const controller = new AbortController()
        request = controller
        let delay = scope === 'all' ? 5_000 + Math.random() * 3_000 : 60_000
        try {
            const result = await listStudentExams(controller.signal)
            if (controller.signal.aborted) return
            const items = scope === 'homework' ? result.filter(item => item.kind === 'homework') : result
            // The API decides the state. Stagger reads just after the next transition.
            const jitter = Math.random() * 150
            for (const item of items) {
                const ms = item.next_change_ms
                if (ms != null && ms > 0) delay = Math.min(delay, ms + jitter)
            }
            onData(items)
        } catch {
            if (!controller.signal.aborted) onError()
        } finally {
            if (!controller.signal.aborted) timer = window.setTimeout(refresh, delay)
        }
    }

    void refresh()
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('online', refresh)
    return () => {
        request?.abort()
        window.clearTimeout(timer)
        document.removeEventListener('visibilitychange', refresh)
        window.removeEventListener('online', refresh)
    }
}
