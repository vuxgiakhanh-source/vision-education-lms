'use client'

import { RetryButton } from '../../../../../components/RetryButton'
import { useState } from 'react'
import { CalendarDays, ChevronRight, Plus, UserRound } from 'lucide-react'
import { useAuthProfile } from '../../../../auth/guards/AuthGuard'
import { useTeacherScheduleData } from '../../../schedule/services/useTeacherScheduleData'
import { loadClassDuties } from '../../../schedule/shift_transfers/services/shiftService'
import { TeacherDutyDialog, dutyName, type DutySelection } from './TeacherDutyDialog'
import { searchText } from '../../../../../lib/text'
import { formatLessonDate } from '../../../sessions/components/TeacherSessionDialog'
import { TeacherSessionAdjustmentDialog } from '../../../sessions/components/TeacherSessionAdjustmentDialog'
import type { TeacherSessionRecord } from '../../../sessions/types/teacherSessionTypes'
import { TeacherAddSessionsDialog } from './TeacherAddSessionsDialog'
import { TeacherMakeupSessionDialog } from './TeacherMakeupSessionDialog'
import type { ClassSessionPreview } from '../types/classSessionPreview'
import styles from '../../components/teacherClassesPageClasses'
import layout from './teacherClassSessionsClasses'

const sessionLabels = { upcoming: 'Sắp diễn ra', live: 'Đang diễn ra', past: 'Đã qua', cancelled: 'Đã nghỉ · cần buổi bù' }

export function TeacherClassSessions({ classId, createdSessions, cancelled = [], addToClassId, onChanged }: {
    classId: string
    createdSessions: ClassSessionPreview[]
    /** Buổi đã nghỉ chưa có buổi bù (lớp thật). Hiện xen trong danh sách, bấm vào để xếp buổi bù. */
    cancelled?: TeacherSessionRecord[]
    /** ID lớp thật còn mở: bật nút Thêm buổi học. */
    addToClassId?: number
    /** Lớp thật: dời hoặc hoán đổi bằng API rồi tải lại danh sách. */
    onChanged: () => void
}) {
    // Giáo viên và trợ giảng phụ trách lớp; API chỉ trả buổi chưa kết thúc cho trợ giảng.
    const role = useAuthProfile()?.role
    const canAssign = role === 'teacher' || role === 'teaching_assistant'
    const assignments = useTeacherScheduleData(!canAssign, classId.replace(/^db-/, ''), loadClassDuties)
    const [editingDuty, setEditingDuty] = useState<DutySelection>()
    const [status, setStatus] = useState('')
    const [query, setQuery] = useState('')
    const [selected, setSelected] = useState<TeacherSessionRecord>()
    const [notice, setNotice] = useState('')
    const [adding, setAdding] = useState(false)
    const [makeup, setMakeup] = useState<TeacherSessionRecord>()
    const sessions = createdSessions.filter(record => record.owner === classId)
        .sort((first, second) => (second.teachingWeek ?? 0) - (first.teachingWeek ?? 0) || second.startsAt.localeCompare(first.startsAt))
    const rows: (Omit<ClassSessionPreview, 'state'> & { state: keyof typeof sessionLabels })[] = [
        ...sessions,
        ...cancelled.map(record => ({ ...record, owner: classId, week: `Buổi ${record.teachingWeek}`, state: 'cancelled' as const })),
    ].sort((first, second) => (second.teachingWeek ?? 0) - (first.teachingWeek ?? 0) || second.startsAt.localeCompare(first.startsAt))
    const matches = rows.filter(({ week, topic, state }) =>
        (!status || status === state) &&
        searchText(`${week} ${topic} ${week.replace('Buổi', 'Tuần')}`).includes(searchText(query)),
    )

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
                    {assignments.failed && <p role="alert">Chưa tải được phân công. <RetryButton onClick={assignments.retry} /></p>}
                    <ul className={layout.sessionList}>
                        {matches.map(session => {
                            const { week, topic, date, timeRange, state } = session
                            const data = canAssign && state !== 'cancelled' ? assignments.data : undefined
                            const duty = data?.sessions[session.id]
                            const label = duty && data ? dutyName(duty, data.staff) : ''
                            const tag = duty && { primary: '', cover: 'Làm thay', swap: 'Đổi ca', confirmed: 'Đã xác nhận', pending: 'Chờ xác nhận', excluded: '' }[duty.kind]
                            return (
                                <li key={`${state}-${session.id}`} className={layout.sessionRow}>
                                    <span className={layout.sessionWeek}>{week}</span>
                                    <button type="button" className={layout.sessionCopy} aria-label={`${week} · ${topic} · ${date} · ${timeRange}`} onClick={() => {
                                        if (state === 'cancelled') setMakeup(session)
                                        else setSelected(session)
                                    }}>
                                        <strong>{topic}</strong><small>{formatLessonDate(date)} · {timeRange}</small>
                                    </button>
                                    {duty && data && <button className={layout.duty} type="button"
                                        aria-label={`${week} · ${duty.ended ? 'Xác nhận công' : 'Đổi trợ giảng'} · ${label}`}
                                        onClick={() => setEditingDuty({ session, duty, staff: data.staff })}>
                                        <UserRound size={16} aria-hidden="true" />{label}{tag && <em>{tag}</em>}
                                    </button>}
                                    <span className={styles.sessionStatus} data-state={state}>{sessionLabels[state]}</span>
                                    <ChevronRight size={16} aria-hidden="true" />
                                </li>
                            )
                        })}
                        {matches.length === 0 && <li className={styles.empty}>{sessions.length ? 'Không tìm thấy buổi học phù hợp.' : 'Lớp chưa có buổi học.'}</li>}
                    </ul>
                {notice && <p role="status" className={styles.empty}>{notice}</p>}
            </div>
            {editingDuty && <TeacherDutyDialog {...editingDuty} close={saved => {
                setEditingDuty(undefined)
                assignments.retry()
                if (saved) {
                    setNotice(editingDuty.duty.ended ? 'Đã cập nhật công.' : 'Đã lưu phân công cho buổi này.')
                    onChanged()
                }
            }} />}
            {adding && addToClassId !== undefined && (
                <TeacherAddSessionsDialog classId={addToClassId} lessons={sessions} onClose={() => setAdding(false)} onAdded={message => {
                    setNotice(message)
                    onChanged()
                }} />
            )}
            {makeup && (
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
            {selected && (
                // Lớp thật: buổi sắp tới đủ bốn thao tác. Buổi đang diễn ra hoặc vừa qua chỉ dời hoặc cho nghỉ khi chưa ai có mặt
                // (backend kiểm), và vẫn sửa được nội dung để ghi lại bài đã dạy.
                <TeacherSessionAdjustmentDialog
                    session={selected}
                    showClassDetails={false}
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
            )}
        </>
    )
}
