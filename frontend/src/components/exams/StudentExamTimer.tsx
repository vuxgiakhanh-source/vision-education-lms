import { Timer } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { ExamTiming } from './examTiming'
import * as ui from './studentExamClasses'

export function StudentExamTimer({ endsAt, totalMs }: ExamTiming) {
    const [now, setNow] = useState(() => Date.now())
    useEffect(() => {
        const timer = window.setInterval(() => setNow(Date.now()), 250)
        return () => window.clearInterval(timer)
    }, [])
    const remaining = Math.max(0, endsAt - now)
    const seconds = Math.ceil(remaining / 1000)
    const urgent = seconds <= 60 || undefined
    return <>
        <span className={ui.timer(!!urgent)} data-urgent={urgent} role="timer" aria-label="Thời gian còn lại">
            <Timer className={ui.timerIcon} aria-hidden="true" />{String(Math.floor(seconds / 60)).padStart(2, '0')}:{String(seconds % 60).padStart(2, '0')}
        </span>
        <progress className={ui.topProgress(!!urgent)} data-urgent={urgent} max={totalMs}
            value={Math.min(remaining, totalMs)} aria-label="Thời gian còn lại của lượt thi" />
    </>
}
