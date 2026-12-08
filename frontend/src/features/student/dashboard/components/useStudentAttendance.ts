import { isAxiosError } from 'axios'
import { useEffect, useRef, useState } from 'react'
import { parseCenterDateTime } from '../../../../lib/date'
import { checkInStudent, getStudentAttendance, type StudentAttendanceResponse } from '../services/studentAttendanceService'

const refreshInterval = 30_000

function untilCenterTime(value: string, serverNow: string) {
    return parseCenterDateTime(value) - parseCenterDateTime(serverNow)
}

export function useStudentAttendance(enabled: boolean) {
    const [current, setCurrent] = useState<StudentAttendanceResponse | null>(null)
    const [loadFailed, setLoadFailed] = useState(false)
    const [message, setMessage] = useState('')
    const [saving, setSaving] = useState(false)
    const [reload, setReload] = useState(0)
    const revision = useRef(0)
    const endsOnClient = useRef(0)
    const submitting = useRef(false)

    useEffect(() => {
        if (!enabled) return
        const controller = new AbortController()
        let timer: number | undefined
        let loading = false

        async function refresh() {
            if (loading || document.hidden || controller.signal.aborted) return
            window.clearTimeout(timer)
            loading = true
            const requestRevision = revision.current
            const startedAt = performance.now()
            let wait = refreshInterval
            let expires = false
            try {
                const result = await getStudentAttendance(controller.signal)
                if (controller.signal.aborted || revision.current !== requestRevision || submitting.current) return
                setLoadFailed(false)
                let visibleResult: StudentAttendanceResponse | null = result
                if (result.lesson) {
                    const now = performance.now()
                    endsOnClient.current = startedAt + untilCenterTime(result.lesson.ends_at, result.server_now)
                    if (result.lesson.state === 'upcoming') {
                        wait = Math.min(wait, Math.max(untilCenterTime(result.lesson.starts_at, result.server_now), 50))
                    } else {
                        const remaining = endsOnClient.current - now
                        if (remaining <= 0) visibleResult = null
                        if (remaining < wait) {
                            wait = Math.max(remaining, 50)
                            expires = true
                        }
                    }
                }
                setCurrent(visibleResult)
            } catch {
                if (!controller.signal.aborted && revision.current === requestRevision && !submitting.current) {
                    setCurrent(null)
                    setLoadFailed(true)
                }
            } finally {
                loading = false
                if (!controller.signal.aborted) timer = window.setTimeout(() => {
                    if (expires && revision.current === requestRevision && !submitting.current) setCurrent(null)
                    void refresh()
                }, wait)
            }
        }

        void refresh()
        window.addEventListener('focus', refresh)
        document.addEventListener('visibilitychange', refresh)
        return () => {
            controller.abort()
            window.clearTimeout(timer)
            window.removeEventListener('focus', refresh)
            document.removeEventListener('visibilitychange', refresh)
        }
    }, [enabled, reload])

    function retry() {
        setLoadFailed(false)
        setReload(value => value + 1)
    }

    async function checkIn() {
        const lesson = current?.lesson
        if (!lesson || lesson.state !== 'open' || submitting.current) return
        if (performance.now() >= endsOnClient.current) {
            setCurrent(null)
            setMessage('Buổi học đã hết giờ điểm danh.')
            retry()
            return
        }
        submitting.current = true
        revision.current += 1
        setSaving(true)
        setMessage('')
        try {
            setCurrent(await checkInStudent(lesson.id))
        } catch (error) {
            const detail = isAxiosError<{ detail?: string }>(error) ? error.response?.data.detail : undefined
            setCurrent(null)
            setMessage(typeof detail === 'string' ? detail : 'Chưa xác nhận được điểm danh. Đang tải lại buổi học.')
        } finally {
            submitting.current = false
            setSaving(false)
            retry()
        }
    }

    return { current, loadFailed, message, saving, checkIn, retry }
}
