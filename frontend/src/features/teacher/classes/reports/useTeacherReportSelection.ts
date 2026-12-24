import { useEffect, useState } from 'react'
import { useLiveRevision } from '../../../../lib/useLiveRevision'
import { lessonOptions } from '../components/sessionOptions'
import { getClasses } from '../overview/services/teacherClassesService'
import { getTeacherClassAttendanceSchedule } from '../attendance/services/teacherAttendanceService'
import { formatDayMonthYear } from '../../../../lib/date'
import { getReportWeeks, type ExportSection } from './services/reportService'

type Option = { id: number; week?: number; label: string; month: string }

async function periods(classIds: number[], signal: AbortSignal) {
    if (classIds.length > 1) {
        const weeks = await getReportWeeks(classIds, signal)
        const options = weeks.map(({ week, first, last }) => {
            const start = formatDayMonthYear(first.slice(0, 10))
            const end = formatDayMonthYear(last.slice(0, 10))
            return { id: Number(first.slice(0, 4)) * 10000 + week, week, label: `Buổi ${week} · ${start}` + (start === end ? '' : ' – ' + end), month: first.slice(0, 7) }
        })
        return { options, initial: options[0]?.id }
    }
    const data = await getTeacherClassAttendanceSchedule(classIds[0], signal)
    const options = lessonOptions(data.sessions).map((row, i) => ({
        id: Number(row.id), label: row.label, month: data.sessions[i].date.slice(0, 7),
    }))
    return { options, initial: data.defaultSessionId ?? options[0]?.id }
}

export function useTeacherReportSelection(classId: number, title: string, month: string) {
    const [bySession, changeMode] = useState(false)
    const classRevision = useLiveRevision(true, 'class_catalog')
    const scheduleRevision = useLiveRevision(bySession, 'schedule', 'classes')
    const [period, setPeriod] = useState(month)
    const [selected, setSelected] = useState([classId])
    const multiple = selected.length > 1
    const [classes, setClasses] = useState([{ id: classId, name: title }])
    const [schedule, setSchedule] = useState<Option[]>()
    const [session, setSession] = useState<number | null>(null)
    const [loadedRevision, setLoadedRevision] = useState<number>()
    const [loadedClasses, setLoadedClasses] = useState<number>()
    const [sections, setSections] = useState<ExportSection[]>(['grades', 'attendance'])
    const [retry, setRetry] = useState(0)
    const [loadError, setLoadError] = useState(false)
    const [classError, setClassError] = useState(false)

    useEffect(() => {
        const controller = new AbortController()
        getClasses(controller.signal).then(rows => {
            if (controller.signal.aborted) return
            setClassError(false)
            setLoadedClasses(classRevision)
            setClasses(rows.map(row => ({ id: row.id, name: row.name + ' · Khối ' + row.grade })))
        }).catch(() => { if (!controller.signal.aborted) setClassError(true) })
        return () => controller.abort()
    }, [retry, classRevision])

    useEffect(() => {
        if (!bySession || !selected.length) return
        const controller = new AbortController()
        periods(selected, controller.signal).then(data => {
            if (controller.signal.aborted) return
            setSchedule(data.options)
            setLoadedRevision(scheduleRevision)
            setLoadError(false)
            // Only preselect on first load. Never silently export a different lesson after cancellation.
            setSession(old => old === null ? data.initial ?? 0 : data.options.some(row => row.id === old) ? old : 0)
        }).catch(() => { if (!controller.signal.aborted) setLoadError(true) })
        return () => controller.abort()
    }, [bySession, selected, retry, scheduleRevision])

    const lesson = schedule?.find(row => row.id === session)
    const allSelected = classes.length > 0 && classes.every(row => selected.includes(row.id))
    const caption = !selected.length ? 'Chọn lớp' : multiple
        ? allSelected ? 'Tất cả lớp học' : `${selected.length} lớp đã chọn`
        : classes.find(row => row.id === selected[0])?.name

    function chooseClasses(ids: number[]) {
        setSelected(ids)
        setSchedule(undefined)
        setSession(null)
        setLoadedRevision(undefined)
        setLoadError(false)
    }

    function setBySession(value: boolean) {
        changeMode(value)
        setLoadedRevision(undefined)
    }

    const classesReady = loadedClasses === classRevision && !classError && selected.length > 0
        && selected.every(id => classes.some(row => row.id === id))
    const valid = classesReady && sections.length > 0 && (bySession
        ? loadedRevision === scheduleRevision && !!lesson && !loadError
        : /^20\d\d-(0[1-9]|1[0-2])$/.test(period))

    function retrySelection() {
        setRetry(value => value + 1)
    }

    return {
        bySession, setBySession, period, setPeriod, session: session ?? 0, setSession, schedule, loadError,
        classes, selected, multiple, allSelected, caption, chooseClasses, classError, retrySelection,
        sections, setSections, valid, exportMonth: bySession && lesson ? lesson.month : period,
        exportSession: bySession ? (lesson?.week ?? session) : null,
    }
}
