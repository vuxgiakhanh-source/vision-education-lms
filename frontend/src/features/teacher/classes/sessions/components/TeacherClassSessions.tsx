'use client'

import { useRef, useState } from 'react'
import { CalendarDays, ChevronRight, Plus } from 'lucide-react'
import { searchText } from '../../../../../lib/text'
import { formatLessonDate, TeacherSessionDialog } from '../../../sessions/components/TeacherSessionDialog'
import { TeacherSessionAdjustmentDialog, type AdjustmentPreview } from '../../../sessions/components/TeacherSessionAdjustmentDialog'
import type { TeacherSessionRecord } from '../../../sessions/types/teacherSessionTypes'
import { updateTeacherSessionTopic } from '../../../sessions/update_topic/services/updateTopicService'
import { teachingShifts } from '../../../sessions/types/teacherSessionTypes'
import { classSessionRecords } from '../mock/teacherClassSessions.mock'
import { TeacherAddSessionsDialog } from './TeacherAddSessionsDialog'
import { TeacherMakeupSessionDialog } from './TeacherMakeupSessionDialog'
import type { ClassSessionPreview } from '../types/classSessionPreview'
import styles from '../../components/TeacherClassesPage.module.css'
import layout from './TeacherClassSessions.module.css'

const sessionLabels = { upcoming: 'Sắp diễn ra', live: 'Đang diễn ra', past: 'Đã qua', cancelled: 'Đã nghỉ · cần buổi bù' }
const previewToday = '2026-11-23'

export function TeacherClassSessions({ classId, createdSessions, cancelled = [], readOnly = false, addToClassId, onChanged }: {
    classId: string
    createdSessions: ClassSessionPreview[]
    /** Buổi đã nghỉ chưa có buổi bù (lớp thật). Hiện xen trong danh sách, bấm vào để xếp buổi bù. */
    cancelled?: TeacherSessionRecord[]
    readOnly?: boolean
    /** ID lớp thật còn mở: bật nút Thêm buổi học. */
    addToClassId?: number
    /** Lớp thật: dời hoặc hoán đổi bằng API rồi tải lại danh sách. Không truyền thì là bản demo hoặc chỉ xem. */
    onChanged?: () => void
}) {
    const [status, setStatus] = useState('')
    const [query, setQuery] = useState('')
    const [selected, setSelected] = useState<TeacherSessionRecord>()
    const [slots, setSlots] = useState<Record<number, Pick<TeacherSessionRecord, 'date' | 'startsAt' | 'endsAt' | 'timeRange'>>>({})
    const [notice, setNotice] = useState('')
    const [adding, setAdding] = useState(false)
    const [makeup, setMakeup] = useState<TeacherSessionRecord>()
    const trigger = useRef<HTMLButtonElement>(null)
    const allSessions = [...(readOnly || onChanged ? [] : classSessionRecords), ...createdSessions].map(record => ({ ...record, ...slots[record.id] }))
    const sessions = allSessions.filter(record => record.owner === classId)
        .sort((first, second) => (second.teachingWeek ?? 0) - (first.teachingWeek ?? 0) || second.startsAt.localeCompare(first.startsAt))
    const rows: (Omit<ClassSessionPreview, 'state'> & { state: keyof typeof sessionLabels })[] = [
        ...sessions,
        ...cancelled.map(record => ({ ...record, owner: classId, week: `Buổi ${record.teachingWeek}`, state: 'cancelled' as const })),
    ].sort((first, second) => (second.teachingWeek ?? 0) - (first.teachingWeek ?? 0) || second.startsAt.localeCompare(first.startsAt))
    const matches = rows.filter(({ week, topic, state }) =>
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
                            <button type="button" className={`${styles.button} ${styles.primary}`} disabled={addToClassId === undefined} onClick={() => setAdding(true)}>
                                <Plus size={16} aria-hidden="true" />Thêm buổi học
                            </button>
                        </div>
                    </header>
                    <ul className={layout.sessionList}>
                        {matches.map(session => {
                            const { week, topic, date, timeRange, state } = session
                            return (
                                <li key={`${state}-${session.id}`}>
                                    <button type="button" className={layout.sessionRow} onClick={event => {
                                        trigger.current = event.currentTarget
                                        if (state === 'cancelled') setMakeup(session)
                                        else setSelected(session)
                                    }}>
                                        <span className={layout.sessionWeek}>{week}</span>
                                        <span className={layout.sessionCopy}><strong>{topic}</strong><small>{formatLessonDate(date)} · {timeRange}</small></span>
                                        <span className={styles.sessionStatus} data-state={state}>{sessionLabels[state]}</span>
                                        <ChevronRight size={16} aria-hidden="true" />
                                    </button>
                                </li>
                            )
                        })}
                        {matches.length === 0 && <li className={styles.empty}>{sessions.length ? 'Không tìm thấy buổi học phù hợp.' : 'Lớp chưa có buổi học.'}</li>}
                    </ul>
                {notice && <p role="status" className={styles.empty}>{notice}</p>}
            </div>
            {adding && addToClassId !== undefined && onChanged && (
                <TeacherAddSessionsDialog classId={addToClassId} lessons={sessions} onClose={() => setAdding(false)} onAdded={message => {
                    setNotice(message)
                    onChanged()
                }} />
            )}
            {makeup && onChanged && (
                <TeacherMakeupSessionDialog
                    lesson={makeup}
                    upcoming={sessions.filter(item => item.state === 'upcoming')}
                    onClose={() => setMakeup(undefined)}
                    onSaved={message => {
                        setMakeup(undefined)
                        setNotice(message)
                        onChanged()
                    }}
                />
            )}
            {selected && (onChanged ? (
                // Lớp thật: chỉ buổi chưa diễn ra mới dời hoặc hoán đổi được (backend cũng chặn buổi đã bắt đầu hay đã điểm danh).
                sessions.find(item => item.id === selected.id)?.state !== 'upcoming'
                    // Buổi đã qua hoặc đang diễn ra vẫn sửa được nội dung để ghi lại bài đã dạy.
                    ? <TeacherSessionDialog session={selected} onClose={() => setSelected(undefined)} showClassDetails={false}
                        onTopicSave={async topic => {
                            await updateTeacherSessionTopic(selected, topic)
                            setSelected(undefined)
                            setNotice('Đã lưu nội dung buổi học.')
                            onChanged()
                        }}
                        onReload={() => {
                            setSelected(undefined)
                            onChanged()
                        }} />
                    : <TeacherSessionAdjustmentDialog
                        session={selected}
                        sessions={sessions.filter(item => item.state === 'upcoming')}
                        onClose={() => setSelected(undefined)}
                        onSaved={message => {
                            setSelected(undefined)
                            setNotice(message)
                            onChanged()
                        }}
                        onReload={() => {
                            setSelected(undefined)
                            onChanged()
                        }}
                    />
            ) : readOnly ? <TeacherSessionDialog session={selected} onClose={() => setSelected(undefined)} showClassDetails={false} /> : <TeacherSessionAdjustmentDialog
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
