'use client'

import { useRef, useState } from 'react'
import { CalendarDays, ChevronRight, Plus } from 'lucide-react'
import { searchText } from '../../../../../lib/text'
import { formatLessonDate, TeacherSessionDialog } from '../../../sessions/components/TeacherSessionDialog'
import { TeacherSessionAdjustmentDialog, type AdjustmentPreview } from '../../../sessions/components/TeacherSessionAdjustmentDialog'
import type { TeacherSessionRecord } from '../../../sessions/services/teacherSessionService'
import { teachingShifts } from '../../../sessions/types/teacherSessionTypes'
import { classSessionRecords } from '../mock/teacherClassSessions.mock'
import type { ClassSessionPreview } from '../types/classSessionPreview'
import styles from '../../components/TeacherClassesPage.module.css'
import layout from './TeacherClassSessions.module.css'

const sessionLabels = { upcoming: 'Sắp diễn ra', live: 'Đang diễn ra', past: 'Đã qua' }
const previewToday = '2026-11-23'

export function TeacherClassSessions({ classId, createdSessions, readOnly = false }: {
    classId: string
    createdSessions: ClassSessionPreview[]
    readOnly?: boolean
}) {
    const [status, setStatus] = useState('')
    const [query, setQuery] = useState('')
    const [selected, setSelected] = useState<TeacherSessionRecord>()
    const [slots, setSlots] = useState<Record<number, Pick<TeacherSessionRecord, 'date' | 'startsAt' | 'endsAt' | 'timeRange'>>>({})
    const [notice, setNotice] = useState('')
    const trigger = useRef<HTMLButtonElement>(null)
    const allSessions = [...(readOnly ? [] : classSessionRecords), ...createdSessions].map(record => ({ ...record, ...slots[record.id] }))
    const sessions = allSessions.filter(record => record.owner === classId)
        .sort((first, second) => (second.teachingWeek ?? 0) - (first.teachingWeek ?? 0) || second.startsAt.localeCompare(first.startsAt))
    const matches = sessions.filter(({ week, topic, state }) =>
        (!status || status === state) &&
        searchText(`${week} ${topic} ${week.replace('Tuần', 'Buổi')}`).includes(searchText(query)),
    )

    function updateSlots(adjustment: AdjustmentPreview) {
        if (!selected) return
        if (adjustment.kind === 'swap') {
            const { target } = adjustment
            setSlots(current => ({ ...current,
                [selected.id]: { date: target.date, startsAt: target.startsAt, endsAt: target.endsAt, timeRange: target.timeRange },
                [target.id]: { date: selected.date, startsAt: selected.startsAt, endsAt: selected.endsAt, timeRange: selected.timeRange },
            }))
        } else {
            const { date, shift } = adjustment.target
            const [start, end] = teachingShifts[shift].hours
            setSlots(current => ({ ...current, [selected.id]: { date, startsAt: `${date}T${start}:00`, endsAt: `${date}T${end}:00`, timeRange: `${start} – ${end}` } }))
        }
    }

    return (
        <>
            <div className={layout.sessionCard}>
                    <header className={layout.sessionControls}>
                        <h2><CalendarDays size={18} aria-hidden="true" />Các buổi học ({matches.length})</h2>
                        <div className={layout.sessionActions}>
                            <select aria-label="Lọc theo trạng thái" value={status} onChange={event => setStatus(event.target.value)}>
                                <option value="">Tất cả trạng thái</option>
                                {Object.entries(sessionLabels).map(([state, label]) => <option key={state} value={state}>{label}</option>)}
                            </select>
                            <input type="search" aria-label="Tìm buổi học" placeholder="Tìm buổi học…" value={query} onChange={event => setQuery(event.target.value)} />
                            <button type="button" className={`${styles.button} ${styles.primary}`} disabled>
                                <Plus size={16} aria-hidden="true" />Thêm buổi học
                            </button>
                        </div>
                    </header>
                    <ul className={layout.sessionList}>
                        {matches.map(session => {
                            const { week, topic, date, timeRange, state } = session
                            return (
                                <li key={session.id}>
                                    <button type="button" className={layout.sessionRow} onClick={event => {
                                        trigger.current = event.currentTarget
                                        setSelected(session)
                                    }}>
                                        <span className={layout.sessionWeek}>{week}</span>
                                        <span className={layout.sessionCopy}><strong>{topic}</strong><small>{formatLessonDate(date)} · {timeRange}</small></span>
                                        <span className={styles.sessionStatus} data-state={state}>{sessionLabels[state]}</span>
                                        <ChevronRight size={16} aria-hidden="true" />
                                    </button>
                                </li>
                            )
                        })}
                        {matches.length === 0 && <li className={styles.empty}>{sessions.length ? 'Không tìm thấy buổi học phù hợp.' : 'Lớp chưa có buổi trong lịch mẫu.'}</li>}
                    </ul>
                {notice && <p role="status" className={styles.empty}>{notice}</p>}
            </div>
            {selected && (readOnly ? <TeacherSessionDialog session={selected} onClose={() => setSelected(undefined)} showClassDetails={false} /> : <TeacherSessionAdjustmentDialog
                session={selected}
                sessions={allSessions}
                onClose={() => setSelected(undefined)}
                onSaved={message => {
                    setSelected(undefined)
                    setNotice(message)
                    requestAnimationFrame(() => trigger.current?.focus())
                }}
                onReload={() => setSelected(undefined)}
                preview={{ today: previewToday, save: updateSlots }}
            />)}
        </>
    )
}
