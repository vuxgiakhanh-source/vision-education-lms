'use client'

import { CalendarDays, ChartNoAxesColumn, FileChartColumn, ClipboardCheck, Folder, Users } from 'lucide-react'
import { useAuthProfile } from '../../../auth/guards/AuthGuard'
import { useState } from 'react'
import { TeacherClassAttendanceSchedule } from '../attendance/components/TeacherClassAttendanceSchedule'
import { TeacherLiveClassAttendance } from '../attendance/components/TeacherLiveClassAttendance'
import { formatLessonDate } from '../../sessions/components/TeacherSessionDialog'
import type { TeacherSessionRecord } from '../../sessions/types/teacherSessionTypes'
import { TeacherGradeFiles } from '../files/components/TeacherGradeFiles'
import { TeacherClassGrades } from '../grades/components/TeacherClassGrades'
import { TeacherScoreForm } from '../grades/components/TeacherScoreForm'
import { TeacherClassReport } from '../reports/components/TeacherClassReport'
import { TeacherOfficialRoster } from '../students/components/TeacherOfficialRoster'
import { TeacherScheduledSessions } from '../sessions/components/TeacherScheduledSessions'
import styles from './teacherClassesPageClasses'

const classTabs = [
    { id: 'sessions', label: 'Buổi học', icon: CalendarDays },
    { id: 'students', label: 'Học sinh', icon: Users },
    { id: 'attendance', label: 'Điểm danh', icon: ClipboardCheck },
    { id: 'files', label: 'Tài liệu', icon: Folder },
    { id: 'grades', label: 'Điểm số', icon: ChartNoAxesColumn },
    { id: 'reports', label: 'Báo cáo', icon: FileChartColumn },
] as const

const dutyTabs = [
    { id: 'attendance', label: 'Điểm danh', icon: ClipboardCheck },
    { id: 'grades', label: 'Phiếu nhập điểm', icon: ChartNoAxesColumn },
] as const

function TeacherSessionScoreForm({ session }: { session: TeacherSessionRecord }) {
    const [actions, setActions] = useState<HTMLSpanElement | null>(null)
    const [revision, setRevision] = useState(0)
    return <>
        <div className="class-card-head">
            <h2>{formatLessonDate(session.date)} · {session.timeRange}</h2>
            <span ref={setActions} />
        </div>
        <TeacherScoreForm sid={session.id} actions={actions} revision={revision}
            changed={() => setRevision(value => value + 1)} />
    </>
}

type Props = {
    classId?: number
    title: string
    grade?: number
    initialAttendance?: TeacherSessionRecord
    initialAttendanceId?: number
    ended?: boolean
    onRosterChange: () => void
}

export function TeacherClassDetail({ classId, title, grade, initialAttendance, initialAttendanceId, ended = false, onRosterChange }: Props) {
    const assistantShortcut = useAuthProfile()?.role === 'teaching_assistant' && initialAttendance
    const dutySession = assistantShortcut && (assistantShortcut.duty === 'cover' || assistantShortcut.duty === 'swap')
        ? assistantShortcut : undefined
    const tabs = dutySession ? dutyTabs : classTabs
    const [active, setActive] = useState<typeof tabs[number]['id']>('attendance')

    const tabList = (
        <div className={styles.tabs} role="tablist" aria-label={dutySession ? 'Nội dung buổi học' : 'Nội dung lớp'} onKeyDown={event => {
            const index = tabs.findIndex(tab => tab.id === active)
            let next: number
            switch (event.key) {
                case 'Home': next = 0; break
                case 'End': next = tabs.length - 1; break
                case 'ArrowLeft': next = (index + tabs.length - 1) % tabs.length; break
                case 'ArrowRight': next = (index + 1) % tabs.length; break
                default: return
            }
            event.preventDefault()
            setActive(tabs[next].id)
            event.currentTarget.querySelectorAll('button')[next]?.focus()
        }}>
            {tabs.map(({ id, label, icon: Icon }) => (
                <button key={id} type="button" id={`class-tab-${id}`} role="tab"
                    aria-controls={`class-panel-${id}`} aria-selected={active === id} tabIndex={active === id ? 0 : -1} onClick={() => setActive(id)}>
                    <Icon size={16} aria-hidden="true" />{label}
                </button>
            ))}
        </div>
    )
    if (dutySession) return <>
        {tabList}
        <section id="class-panel-attendance" role="tabpanel" aria-labelledby="class-tab-attendance" hidden={active !== 'attendance'}>
            <TeacherLiveClassAttendance session={dutySession} active={active === 'attendance'} />
        </section>
        <section id="class-panel-grades" role="tabpanel" aria-labelledby="class-tab-grades" hidden={active !== 'grades'} className="class-card">
            {active === 'grades' && <TeacherSessionScoreForm key={dutySession.id} session={dutySession} />}
        </section>
    </>

    if (classId === undefined) return <p className="class-card class-empty" role="alert">Không tìm thấy lớp học.</p>

    return (
        <>
            {tabList}
            <section id="class-panel-sessions" role="tabpanel" aria-labelledby="class-tab-sessions" hidden={active !== 'sessions'}>
                {active === 'sessions' && <TeacherScheduledSessions id={classId} className={title} ended={ended} onChange={onRosterChange} />}
            </section>
            <section id="class-panel-students" role="tabpanel" aria-labelledby="class-tab-students" hidden={active !== 'students'}>
                {active === 'students' && <TeacherOfficialRoster classId={classId} onChange={onRosterChange} />}
            </section>
            <section id="class-panel-attendance" role="tabpanel" aria-labelledby="class-tab-attendance" hidden={active !== 'attendance'}>
                {assistantShortcut ? <TeacherLiveClassAttendance session={assistantShortcut} active={active === 'attendance'} /> :
                    <TeacherClassAttendanceSchedule classId={classId} initialSession={initialAttendance}
                        initialSessionId={initialAttendanceId} active={active === 'attendance'} />}
            </section>
            <section id="class-panel-files" role="tabpanel" aria-labelledby="class-tab-files" hidden={active !== 'files'}>
                {grade === undefined ? <p className="class-card class-empty">Chưa xác định được khối của lớp này.</p> :
                    active === 'files' && <TeacherGradeFiles classId={classId} grade={grade} />}
            </section>
            <section id="class-panel-grades" role="tabpanel" aria-labelledby="class-tab-grades" hidden={active !== 'grades'} className="class-card">
                <TeacherClassGrades classId={classId} title={title} active={active === 'grades'} />
            </section>
            <section id="class-panel-reports" role="tabpanel" aria-labelledby="class-tab-reports" hidden={active !== 'reports'}>
                <TeacherClassReport classId={classId} title={title} active={active === 'reports'} />
            </section>
        </>
    )
}
