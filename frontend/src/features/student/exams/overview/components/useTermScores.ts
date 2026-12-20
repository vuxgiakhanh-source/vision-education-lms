import { useLiveRevision } from '../../../../../lib/useLiveRevision'
import { useEffect, useState } from 'react'
import { formatCenterDate } from '../../../../../lib/date'
import { getExamScores, type ExamScore } from '../services/studentExamStatisticsService'

export function schoolTerm(date: string) {
    const year = Number(date.slice(0, 4))
    const month = Number(date.slice(5, 7))
    const startYear = month >= 9 ? year : year - 1
    return { year: startYear, term: month >= 9 || month === 1 ? '1' : '2' }
}

function normalizedScore(item: ExamScore) {
    return item.score !== null && item.max_score !== null && Number(item.max_score) > 0
        ? Math.max(0, Math.min(10, 10 * Number(item.score) / Number(item.max_score)))
        : null
}

export function useTermScores(term: string, preview?: ExamScore[]) {
    const current = schoolTerm(formatCenterDate(new Date()))
    const [loaded, setLoaded] = useState<ExamScore[] | 'failed' | null>(null)
    const [reload, setReload] = useState(0)
    const live = useLiveRevision(!preview, 'exams', 'scores')

    useEffect(() => {
        if (preview) return
        const controller = new AbortController()
        void getExamScores(controller.signal).then(
            ({ data }) => { if (!controller.signal.aborted) setLoaded(data) },
            () => { if (!controller.signal.aborted) setLoaded('failed') },
        )
        return () => controller.abort()
    }, [preview, reload, live])

    const rows = preview ?? loaded
    const attempts = !Array.isArray(rows) ? [] : rows.filter(item => {
        const submitted = schoolTerm(item.submitted_at)
        return preview ? term === '1' : submitted.year === current.year && submitted.term === term
    })
    const graded = attempts.flatMap(item => {
        const value = normalizedScore(item)
        return value === null ? [] : [{ ...item, value }]
    })
    const scoreValues = graded.map(item => item.value)
    const average = scoreValues.length ? scoreValues.reduce((sum, value) => sum + value, 0) / scoreValues.length : null
    const best = scoreValues.length ? Math.max(...scoreValues) : null
    function retry() {
        setLoaded(null)
        setReload(value => value + 1)
    }

    return { rows, attempts, graded, average, best, retry }
}
