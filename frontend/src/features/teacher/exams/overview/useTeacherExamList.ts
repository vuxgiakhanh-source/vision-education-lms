import { useLiveRevision } from '../../../../lib/useLiveRevision'
import { useEffect, useState } from 'react'
import { getTeacherAttendanceClasses, type TeacherAttendanceClass } from '../../classes/attendance/services/teacherAttendanceService'
import { listPublishedExams, type PublishedExam } from './services/publishedExamService'

export function useTeacherExamList(preview: boolean) {
    const [exams, setExams] = useState<PublishedExam[] | null>(null)
    const [failed, setFailed] = useState(false)
    const [reload, setReload] = useState(0)
    const live = useLiveRevision(!preview, 'exams', 'monitor', 'schedule', 'directory')
    const classesRevision = useLiveRevision(!preview, 'classes')
    const [catalog, setCatalog] = useState<TeacherAttendanceClass[]>([])
    useEffect(() => {
        if (preview) return
        const controller = new AbortController()
        void getTeacherAttendanceClasses(controller.signal).then(classes => {
            if (!controller.signal.aborted) setCatalog(classes)
        }).catch(() => {
            // The exam list remains usable without the optional grade lookup.
        })
        return () => controller.abort()
    }, [preview, classesRevision])

    useEffect(() => {
        if (preview) return
        const controller = new AbortController()
        let inFlight = false
        async function refresh() {
            if (inFlight || document.visibilityState === 'hidden') return
            inFlight = true
            try {
                const data = await listPublishedExams(controller.signal)
                if (controller.signal.aborted) return
                setExams(data)
                setFailed(false)
            } catch {
                if (!controller.signal.aborted) setFailed(true)
            } finally {
                inFlight = false
            }
        }
        void refresh()
        const interval = window.setInterval(refresh, 15_000)
        document.addEventListener('visibilitychange', refresh)
        return () => {
            controller.abort()
            window.clearInterval(interval)
            document.removeEventListener('visibilitychange', refresh)
        }
    }, [preview, reload, live, classesRevision])

    function retry() {
        setReload(value => value + 1)
    }

    return { exams, catalog, failed, retry }
}
