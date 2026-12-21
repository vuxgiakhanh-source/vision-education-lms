import { useLiveRevision } from '../../../../lib/useLiveRevision'
import { useCallback, useEffect, useRef, useState } from 'react'
import { isAxiosError } from 'axios'
import { formatCenterDate } from '../../../../lib/date'
import { getTeacherClassAttendanceSchedule } from '../attendance/services/teacherAttendanceService'
import { getSessionGrades, type GradeReport, getClassGrades, type ClassGrades } from './services/classGradesService'
import { getReport } from '../reports/services/reportService'

function periodGrades(report: GradeReport, title: string): ClassGrades {
    return {
        name: title,
        exams: report.exams,
        students: report.current.students.map(row => {
            const cells = new Map(report.cells[row.id]?.map(cell => [cell.exam_id, cell]))
            return {
                id: row.id, full_name: row.name, average: row.score,
                needs_attention: row.score != null && row.score < 5,
                cells: report.exams.map(exam => cells.get(exam.id) ?? {
                    exam_id: exam.id, status: 'not_assigned', score: null,
                }),
            }
        }),
    }
}

export type ClassGradesProps = { classId: number; active: boolean; title: string }

export function useTeacherClassGrades({ classId, active, title }: ClassGradesProps) {
    const [revision, setRevision] = useState(0)
    const live = useLiveRevision(active, 'reports', 'classes')
    const [mode, setMode] = useState('month')
    const wholeCourse = mode === 'all'
    const bySession = mode === 'session'
    const scheduleRevision = useLiveRevision(active && bySession, 'schedule', 'classes')
    const [schedule, setSchedule] = useState<Awaited<ReturnType<typeof getTeacherClassAttendanceSchedule>>>()
    const [scheduleFailed, setScheduleFailed] = useState(false)
    const [sessionId, setSessionId] = useState(0)
    // A cancelled lesson can disappear from the report and sheet before the schedule event arrives.
    const sequence = useRef(0)
    const applied = useRef(0)
    const loadSchedule = useCallback(async (signal: AbortSignal) => {
        const number = ++sequence.current
        const next = await getTeacherClassAttendanceSchedule(classId, signal)
        if (!signal.aborted && number > applied.current) {
            applied.current = number
            setSchedule(next)
            setScheduleFailed(false)
            setSessionId(id => next.sessions.some(row => row.id === id) ? id : next.defaultSessionId ?? next.sessions[0]?.id ?? 0)
        }
        return next
    }, [classId])
    const sessionRemoved = useCallback(async (error: unknown, id: number, signal: AbortSignal) => {
        if (!isAxiosError(error) || error.response?.status !== 404) return false
        try {
            const next = await loadSchedule(signal)
            return !next.sessions.some(row => row.id === id)
        } catch {
            return false
        }
    }, [loadSchedule])
    useEffect(() => {
        if (!active || !bySession) return
        const controller = new AbortController()
        loadSchedule(controller.signal).catch(() => {
            if (!controller.signal.aborted) setScheduleFailed(true)
        })
        return () => controller.abort()
    }, [active, bySession, loadSchedule, revision, scheduleRevision])
    const [month, setMonth] = useState(() => formatCenterDate(new Date()).slice(0, 7))
    const [result, setResult] = useState<{ key: string; data: ClassGrades; report?: GradeReport }>()
    const [errorKey, setErrorKey] = useState('')
    const key = classId + ':' + (wholeCourse ? 'all' : bySession ? 'session-' + sessionId : month)
    const valid = bySession ? !!sessionId : wholeCourse || /^20\d{2}-(0[1-9]|1[0-2])$/.test(month)
    const failed = errorKey === key
    const data = result?.key === key ? result.data : undefined

    useEffect(() => {
        if (!active || !valid) return
        const controller = new AbortController()
        async function load() {
            const signal = controller.signal
            try {
                const report = wholeCourse ? undefined : bySession
                    ? await getSessionGrades(classId, sessionId, signal)
                    : await getReport(month, classId, signal)
                const grades = report ? periodGrades(report, title) : await getClassGrades(classId, signal)
                if (signal.aborted) return
                setResult({ key, data: grades, report })
                setErrorKey('')
            } catch (error) {
                if (bySession && !signal.aborted && await sessionRemoved(error, sessionId, signal)) return
                if (!signal.aborted) setErrorKey(key)
            }
        }
        void load()
        return () => controller.abort()
    }, [classId, active, revision, wholeCourse, bySession, sessionId, key, month, title, valid, live, sessionRemoved])

    function refresh() {
        setRevision(value => value + 1)
    }

    return {
        mode, setMode, bySession, month, setMonth, schedule, scheduleFailed, sessionId, setSessionId,
        revision, refresh, sessionRemoved, failed, valid, data, report: result?.key === key ? result.report : undefined,
    }
}
