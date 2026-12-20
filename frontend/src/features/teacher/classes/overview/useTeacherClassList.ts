import { useLiveRevision } from '../../../../lib/useLiveRevision'
import { useEffect, useState } from 'react'
import { getClasses, type ClassOverview } from './services/teacherClassesService'

export function useTeacherClassList(skipClassList: boolean) {
    const [attendanceClasses, setAttendanceClasses] = useState<ClassOverview[] | 'failed' | null>(null)
    const [classListFailed, setClassListFailed] = useState(false)
    const [classListRetry, setClassListRetry] = useState(0)
    const live = useLiveRevision(!skipClassList, 'classes', 'schedule', 'roster')

    useEffect(() => {
        if (skipClassList) return
        const request = new AbortController()
        void getClasses(request.signal).then(result => {
            if (request.signal.aborted) return
            setClassListFailed(false)
            setAttendanceClasses(result)
        }, () => {
            if (request.signal.aborted) return
            setClassListFailed(true)
            setAttendanceClasses(previous => Array.isArray(previous) ? previous : 'failed')
        })
        return () => request.abort()
    }, [skipClassList, classListRetry, live])

    useEffect(() => {
        if (skipClassList) return
        function reload() {
            if (document.visibilityState === 'visible') setClassListRetry(value => value + 1)
        }
        const timer = window.setInterval(reload, 60000)
        document.addEventListener('visibilitychange', reload)
        window.addEventListener('online', reload)
        return () => {
            window.clearInterval(timer)
            document.removeEventListener('visibilitychange', reload)
            window.removeEventListener('online', reload)
        }
    }, [skipClassList])

    function retryClassList() {
        setAttendanceClasses(null)
        setClassListRetry(current => current + 1)
    }

    function refreshClasses() {
        setClassListRetry(value => value + 1)
    }

    return { attendanceClasses, classListFailed, retryClassList, refreshClasses }
}
