import { ChevronLeft, ChevronRight, GraduationCap } from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import styles from './TeacherClassOverview.module.css'

export function TeacherClassGroup({ grade, count, action, children }: { grade: number; count: number; action?: ReactNode; children: ReactNode }) {
    const track = useRef<HTMLUListElement>(null)
    const [edges, setEdges] = useState({ start: true, end: true })
    const overflowing = !(edges.start && edges.end)
    const headingId = `teacher-grade-${grade}`
    const trackId = `${headingId}-classes`

    function updateEdges() {
        const list = track.current
        if (!list) return
        const start = list.scrollLeft <= 1
        const end = list.scrollWidth - list.clientWidth - list.scrollLeft <= 1
        setEdges(previous => previous.start === start && previous.end === end ? previous : { start, end })
    }

    useEffect(() => {
        const list = track.current
        if (!list) return
        const observer = new ResizeObserver(updateEdges)
        observer.observe(list)
        return () => observer.disconnect()
    }, [count])

    function scrollClasses(direction: -1 | 1) {
        const list = track.current
        if (!list || (direction === -1 ? edges.start : edges.end)) return
        const first = list.children[0]
        const second = list.children[1]
        if (!first || !second) return
        const step = second.getBoundingClientRect().left - first.getBoundingClientRect().left
        if (step <= 0) return
        const position = list.scrollLeft / step
        const next = direction === 1 ? Math.floor(position + .01) + 1 : Math.ceil(position - .01) - 1
        list.scrollTo({ left: next * step })
        updateEdges()
    }

    return (
        <section className={styles.grade} data-grade={grade} aria-labelledby={headingId}>
            <div className={styles.gradeHeader}>
                <h2 id={headingId}>
                    <span className={styles.gradeIcon}><GraduationCap size={19} aria-hidden="true" /></span>
                    Khối {grade} <small>· {count} lớp</small>
                </h2>
                {(action || overflowing) && (
                    <div className={styles.scrollControls}>
                        {action}
                        {overflowing && <button type="button" aria-label={`Xem lớp trước trong Khối ${grade}`} aria-controls={trackId}
                            aria-disabled={edges.start} onClick={() => scrollClasses(-1)}>
                            <ChevronLeft size={18} aria-hidden="true" />
                        </button>}
                        {overflowing && <button type="button" aria-label={`Xem lớp sau trong Khối ${grade}`} aria-controls={trackId}
                            aria-disabled={edges.end} onClick={() => scrollClasses(1)}>
                            <ChevronRight size={18} aria-hidden="true" />
                        </button>}
                    </div>
                )}
            </div>
            <ul id={trackId} ref={track} className={styles.grid}
                style={{ '--class-count': Math.max(count, 1) } as CSSProperties}
                tabIndex={overflowing ? 0 : undefined} aria-labelledby={overflowing ? headingId : undefined}
                onScroll={updateEdges}>
                {children}
            </ul>
        </section>
    )
}
