'use client'

import { CalendarDays, ChartNoAxesColumn, FileChartColumn, ClipboardCheck, Folder, Users } from 'lucide-react'
import { useAuthProfile } from '../../../auth/guards/AuthGuard'
import { useState } from 'react'
import { TeacherClassAttendance } from '../attendance/components/TeacherClassAttendance'
import { TeacherClassAttendanceSchedule } from '../attendance/components/TeacherClassAttendanceSchedule'
import { TeacherLiveClassAttendance } from '../attendance/components/TeacherLiveClassAttendance'
import type { AttendanceCandidate, AttendancePreview } from '../attendance/types/attendancePreview'
import { classAttendancePreview } from '../attendance/mock/teacherClassAttendance.mock'
import type { ClassSessionPreview } from '../sessions/types/classSessionPreview'
import { formatLessonDate } from '../../sessions/components/TeacherSessionDialog'
import type { TeacherSessionRecord } from '../../sessions/types/teacherSessionTypes'
import { formatCenterDateTime } from '../../../../lib/date'
import { TeacherClassFiles } from '../files/components/TeacherClassFiles'
import { TeacherGradeFiles } from '../files/components/TeacherGradeFiles'
import { TeacherClassGrades } from '../grades/components/TeacherClassGrades'
import { TeacherScoreForm } from '../grades/components/TeacherScoreForm'
import { TeacherClassReport } from '../reports/components/TeacherClassReport'
import { TeacherClassStudents } from '../students/components/TeacherClassStudents'
import { TeacherOfficialRoster } from '../students/components/TeacherOfficialRoster'
import { TeacherClassSessions } from '../sessions/components/TeacherClassSessions'
import { TeacherScheduledSessions } from '../sessions/components/TeacherScheduledSessions'
import { classStudentPreview } from '../../students/mock/teacherClassStudents.mock'
import type { StudentPreview } from '../../students/types/studentPreview'
import { useTeacherStudentPreview } from '../../students/components/TeacherStudentPreviewProvider'
import styles from './TeacherClassesPage.module.css'
import './TeacherClassPanels.css'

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
    classId: string
    title: string
    grade?: number
    total: number
    capacity: number
    added: string[]
    createdSessions: ClassSessionPreview[]
    classSchedule?: ClassSessionPreview[]
    initialAttendance?: TeacherSessionRecord
    attendanceClassId?: number
    liveOnly?: boolean
    ended?: boolean
    attendanceCandidates: AttendanceCandidate[]
    available: string[]
    onAdd: (names: string[]) => void
    onRosterChange: () => void
}

export function TeacherClassDetail({ classId, title, grade, total, capacity, added, createdSessions, classSchedule, initialAttendance, attendanceClassId, liveOnly = false, ended = false, attendanceCandidates, available, onAdd, onRosterChange }: Props) {
    const assistantShortcut = useAuthProfile()?.role === 'teaching_assistant' && liveOnly && initialAttendance
    const dutySession = assistantShortcut && (assistantShortcut.duty === 'cover' || assistantShortcut.duty === 'swap')
        ? assistantShortcut : undefined
    const tabs = dutySession ? dutyTabs : classTabs
    const liveAttendanceClassId = attendanceClassId ?? (liveOnly ? initialAttendance?.classId : undefined)
    const [active, setActive] = useState<typeof tabs[number]['id']>(initialAttendance || attendanceClassId ? 'attendance' : 'sessions')
    const [attendanceOpening, setAttendanceOpening] = useState<{ at: number }>()
    const { newStudents } = useTeacherStudentPreview()
    function selectTab(tab: typeof tabs[number]['id'], selectedAt: number) {
        if (tab === 'attendance' && !liveOnly) setAttendanceOpening({ at: selectedAt })
        setActive(tab)
    }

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
            selectTab(tabs[next].id, Date.now())
            event.currentTarget.querySelectorAll('button')[next]?.focus()
        }}>
            {tabs.map(({ id, label, icon: Icon }) => (
                <button key={id} type="button" id={`class-tab-${id}`} role="tab"
                    aria-controls={`class-panel-${id}`} aria-selected={active === id} tabIndex={active === id ? 0 : -1} onClick={() => selectTab(id, Date.now())}>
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

    const students = classStudentPreview[classId] ?? []
    const addedProfiles: StudentPreview[] = added.map(name => ({
        name, present: 'Chưa có dữ liệu', percent: 0, score: '—', meta: `Lớp ${title}`, alert: false, other: '0 buổi', guardian: 'Chưa cập nhật', note: 'Chưa có nhận xét.', records: [],
    }))
    const initialSession = classSchedule?.find(session => session.state !== 'past') ?? classSchedule?.at(-1)
    const scheduledAttendance: AttendancePreview | undefined = initialSession && classSchedule ? {
        initial: String(initialSession.id),
        sessions: Object.fromEntries(classSchedule.map(session => [session.id, {
            name: session.week, title: `${session.week} · ${formatLessonDate(session.date)}`, time: session.timeRange, rows: [],
            startsAt: session.startsAt, endsAt: session.endsAt,
        }])),
    } : undefined
    const roster = [...newStudents.filter(student => student.classId === classId), ...students, ...addedProfiles]
    const selectedWeek = initialAttendance?.teachingWeek === undefined ? 'Buổi học' : `Buổi ${initialAttendance.teachingWeek}`
    const attendanceKey = initialAttendance && `dashboard-${initialAttendance.id}`
    const attendance = initialAttendance && attendanceKey ? {
        initial: attendanceKey,
        sessions: {
            ...(liveOnly ? {} : (scheduledAttendance ?? classAttendancePreview[classId])?.sessions),
            [attendanceKey]: {
                name: selectedWeek,
                title: `${selectedWeek} · ${formatLessonDate(initialAttendance.date)}`,
                time: `${initialAttendance.timeRange} · ${initialAttendance.topic}`,
                startsAt: initialAttendance.startsAt, endsAt: initialAttendance.endsAt,
                rows: liveOnly ? [] : roster.map(student => ({ name: student.name, from: '', status: 'pending' as const })),
            },
        },
    } : scheduledAttendance
    const now = initialAttendance ? formatCenterDateTime(new Date()) : ''
    const shortcutSession: ClassSessionPreview | undefined = initialAttendance ? {
        ...initialAttendance,
        id: liveOnly ? initialAttendance.id : createdSessions.reduce((minimum, session) => Math.min(minimum, session.id), 0) - 1,
        owner: classId, week: selectedWeek,
        state: now < initialAttendance.startsAt ? 'upcoming' : now < initialAttendance.endsAt ? 'live' : 'past',
    } : undefined

    return (
        <>
            {tabList}
            <section id="class-panel-sessions" role="tabpanel" aria-labelledby="class-tab-sessions" hidden={active !== 'sessions'}>
                {liveAttendanceClassId ? active === 'sessions' && <TeacherScheduledSessions id={liveAttendanceClassId} className={title} ended={ended} onChange={onRosterChange} /> :
                    <TeacherClassSessions classId={classId} readOnly={liveOnly}
                        createdSessions={shortcutSession ? [...(liveOnly ? [] : createdSessions), shortcutSession] : createdSessions} />}
            </section>
            <section id="class-panel-students" role="tabpanel" aria-labelledby="class-tab-students" hidden={active !== 'students'}>
                {liveAttendanceClassId ? active === 'students' && <TeacherOfficialRoster classId={liveAttendanceClassId} onChange={onRosterChange} /> :
                    liveOnly ? <p className="class-card class-empty">Mở lớp từ danh sách lớp để xem học sinh chính thức.</p> :
                    <TeacherClassStudents title={title} grade={grade ?? 0} total={total} capacity={capacity}
                        students={roster} available={available.map(name => ({ key: name, label: name }))} onAdd={onAdd} />}
            </section>
            <section id="class-panel-attendance" role="tabpanel" aria-labelledby="class-tab-attendance" hidden={active !== 'attendance'}>
                {assistantShortcut ? <TeacherLiveClassAttendance session={assistantShortcut} active={active === 'attendance'} /> : liveAttendanceClassId !== undefined ?
                    <TeacherClassAttendanceSchedule classId={liveAttendanceClassId} initialSession={initialAttendance} active={active === 'attendance'} /> :
                    liveOnly && initialAttendance ? <TeacherLiveClassAttendance session={initialAttendance} active={active === 'attendance'} /> :
                        <TeacherClassAttendance classId={classId} added={added} candidates={attendanceCandidates} previewSource={attendance}
                            opening={attendanceOpening} requestedSessionId={attendanceKey} />}
            </section>
            <section id="class-panel-files" role="tabpanel" aria-labelledby="class-tab-files" hidden={active !== 'files'}>
                {liveAttendanceClassId !== undefined && grade !== undefined ? active === 'files' && <TeacherGradeFiles classId={liveAttendanceClassId} grade={grade} /> :
                    liveOnly || grade === undefined ? <p className="class-card class-empty">Kho tài liệu của lớp này chưa được kết nối.</p> :
                    <TeacherClassFiles grade={grade} active={active === 'files'} />}
            </section>
            <section id="class-panel-grades" role="tabpanel" aria-labelledby="class-tab-grades" hidden={active !== 'grades'} className="class-card">
                {liveAttendanceClassId !== undefined
                    ? <TeacherClassGrades classId={liveAttendanceClassId} title={title} active={active === 'grades'} />
                    : <p className="class-empty">Điểm số chỉ có ở lớp dùng dữ liệu thật.</p>}
            </section>
            <section id="class-panel-reports" role="tabpanel" aria-labelledby="class-tab-reports" hidden={active !== 'reports'}>
                {liveAttendanceClassId !== undefined
                    ? <TeacherClassReport classId={liveAttendanceClassId} title={title} active={active === 'reports'} />
                    : <p className="class-card class-empty">Báo cáo chỉ có ở lớp dùng dữ liệu thật.</p>}
            </section>
        </>
    )
}
