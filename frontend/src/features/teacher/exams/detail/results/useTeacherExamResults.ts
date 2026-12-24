import { useLiveRevision } from '../../../../../lib/useLiveRevision'
import { useEffect, useRef, useState } from 'react'
import { examClassKey, examClassLabels } from '../../examClasses'
import { listLateSubmissions } from '../services/teacherAttemptService'
import { searchText } from '../../../../../lib/text'
import { formatDayMonthYear } from '../../../../../lib/date'
import { getTeacherExamResultExport, getTeacherExamResults, type TeacherExamResult, type TeacherExamResultExportRow } from './services/teacherExamResultsService'
import type { ExamMonitorInfo, ExamMonitorStudent } from '../../overview/services/publishedExamService'

const missingClassLabel = 'Chưa xác định lớp'

function useExamRows<T>(examId: number, revision: number, load: (id: number, signal: AbortSignal) => Promise<T[]>) {
    const [data, setData] = useState<T[] | null>(null)
    const [failed, setFailed] = useState(false)
    const live = useLiveRevision(true, 'monitor', 'exams', 'classes', 'directory')
    const requestRefresh = useRef<() => void>(() => {})

    useEffect(() => {
        requestRefresh.current()
    }, [live])

    useEffect(() => {
        const controller = new AbortController()
        let pending = false
        let queued = false
        async function refresh() {
            if (document.hidden || controller.signal.aborted) return
            if (pending) {
                queued = true
                return
            }
            pending = true
            try {
                const next = await load(examId, controller.signal)
                if (!controller.signal.aborted) {
                    setData(next)
                    setFailed(false)
                }
            } catch {
                if (!controller.signal.aborted) setFailed(true)
            } finally {
                pending = false
                if (queued) {
                    queued = false
                    void refresh()
                }
            }
        }
        requestRefresh.current = refresh
        void refresh()
        const interval = window.setInterval(refresh, 15_000)
        document.addEventListener('visibilitychange', refresh)
        return () => {
            controller.abort()
            window.clearInterval(interval)
            document.removeEventListener('visibilitychange', refresh)
        }
    }, [examId, revision, load])

    return { data, failed }
}

export function useTeacherExamResults(examId: number, exam: Pick<ExamMonitorInfo, 'title' | 'opens_at'>, students: ExamMonitorStudent[]) {
    const hasParticipants = students.length > 0
    const [revision, setRevision] = useState(0)
    const { data: results, failed } = useExamRows(examId, revision, getTeacherExamResults)
    const late = useExamRows(examId, revision, listLateSubmissions)
    const [showHistory, setShowHistory] = useState(false)
    const [selectedClass, setSelectedClass] = useState('')
    const [query, setQuery] = useState('')
    const [exporting, setExporting] = useState(false)
    const [exportError, setExportError] = useState('')
    const currentRows = results?.filter(row => row.is_current !== false) ?? []
    const rows = showHistory ? results ?? [] : currentRows
    const studentIdsByName = new Map<string, Set<number>>()
    for (const row of rows) {
        const key = searchText(row.full_name.trim())
        const ids = studentIdsByName.get(key) ?? new Set<number>()
        ids.add(row.student_id)
        studentIdsByName.set(key, ids)
    }
    function studentIdentity(row: TeacherExamResult) {
        const ids = studentIdsByName.get(searchText(row.full_name.trim()))
        if (!ids || ids.size < 2) return row.full_name
        const birthDate = row.date_of_birth ? ` · ${formatDayMonthYear(row.date_of_birth)}` : ''
        return `${row.full_name}${birthDate} · Mã HS ${row.student_id}`
    }
    const scored = currentRows.flatMap(row => {
        const score = Number(row.score)
        const scale = Number(row.max_score)
        return row.score != null && Number.isFinite(score) && Number.isFinite(scale) && scale > 0 ? [{ row, score, scale }] : []
    })
    const firstScale = scored[0]?.scale
    const scale = firstScale !== undefined && scored.every(item => item.scale === firstScale) ? firstScale : 10
    const values = new Map(scored.map(item => [item.row.attempt_id, item.score * scale / item.scale]))
    const scores = [...values.values()]
    const highest = Math.max(...scores)
    const lowest = Math.min(...scores)
    const statistics = [highest, lowest, scores.reduce((total, value) => total + value, 0) / scores.length]
    const classes = examClassLabels(showHistory ? rows : [
        ...students.filter(student => student.class_id != null), ...rows,
    ], missingClassLabel)
    const term = searchText(query.trim())
    const matchesFilters = (row: TeacherExamResultExportRow) =>
        (!selectedClass || examClassKey(row) === selectedClass) && searchText(row.full_name).includes(term)
    const visible = rows.filter(matchesFilters)
    const canExport = showHistory ? visible.length > 0 : hasParticipants

    async function exportWorkbook() {
        if (exporting || !canExport) return
        setExporting(true)
        setExportError('')
        try {
            const exportRows = showHistory ? visible : (await getTeacherExamResultExport(examId)).filter(matchesFilters)
            if (!exportRows.length) {
                setExportError('Không có học sinh phù hợp để xuất bảng điểm.')
                return
            }
            const { downloadExamResultsWorkbook } = await import('./downloadExamResultsWorkbook')
            const labels = examClassLabels([...students.filter(student => student.class_id != null), ...exportRows], missingClassLabel)
            await downloadExamResultsWorkbook(exportRows.map(row => ({
                ...row,
                class_name: row.class_id == null ? row.class_name : labels.get(examClassKey(row)) ?? row.class_name,
            })), {
                title: exam.title,
                opensAt: exam.opens_at,
                selectedClass: classes.get(selectedClass) ?? '',
                filteredByName: Boolean(term),
                history: showHistory,
            })
        } catch {
            setExportError('Chưa xuất được bảng điểm. Vui lòng thử lại.')
        } finally {
            setExporting(false)
        }
    }

    function refresh() {
        setRevision(value => value + 1)
    }

    return {
        results, failed, late, refresh, showHistory, setShowHistory, selectedClass, setSelectedClass,
        query, setQuery, classes, term, rows, visible, studentIdentity, values, highest, lowest, scale,
        statistics, hasScores: scores.length > 0, exporting, exportError, canExport, exportWorkbook,
    }
}
