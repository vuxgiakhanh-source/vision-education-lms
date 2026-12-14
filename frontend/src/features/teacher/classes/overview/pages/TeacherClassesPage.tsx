'use client'

import Link from 'next/link'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { ArrowRight, BookOpen, FileText, Plus, Settings, Users } from 'lucide-react'
import { getTeacherAttendanceClasses, type TeacherAttendanceClass } from '../../attendance/services/teacherAttendanceService'
import { TeacherClassDetail } from '../../components/TeacherClassDetail'
import { useTeacherClassPreview } from '../../components/TeacherClassPreviewProvider'
import { useTeacherStudentPreview } from '../../../students/components/TeacherStudentPreviewProvider'
import { TeacherCreateClassDialog } from '../../create/components/TeacherCreateClassDialog'
import { classGrades, classWeekdays, type ClassSetup } from '../../create/types/classSetup'
import { classSessionRecords } from '../../sessions/mock/teacherClassSessions.mock'
import type { ClassSessionPreview } from '../../sessions/types/classSessionPreview'
import { classStudentPreview, studentsWithoutClass } from '../../../students/mock/teacherClassStudents.mock'
import type { ClassPreview } from '../../types/classPreview'
import { teacherWeeklyPreview } from '../../../schedule/weekly/mock/teacherWeeklyPreview'
import { formatLessonDate } from '../../../sessions/components/TeacherSessionDialog'
import type { TeacherSessionRecord } from '../../../sessions/services/teacherSessionService'
import { teachingShifts } from '../../../sessions/types/teacherSessionTypes'
import { addCalendarDays, formatCenterDateTime } from '../../../../../lib/date'
import { searchText } from '../../../../../lib/text'
import styles from '../../components/TeacherClassesPage.module.css'
import { TeacherClassGroup } from '../components/TeacherClassGroup'
import overview from '../components/TeacherClassOverview.module.css'

function subscribeToClassHash(onChange: () => void) {
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
}

function availableStudents(classes: ClassPreview[], grade: number) {
    const assigned = new Set(classes.flatMap(entry => entry.addedStudents ?? []))
    return (studentsWithoutClass[grade] ?? []).filter(name => !assigned.has(name))
}

function ClassStats({ entry }: { entry: ClassPreview }) {
    return (
        <div className={overview.stats}>
            <span><Users size={15} aria-hidden="true" />{entry.students} học sinh</span>
            <span><FileText size={15} aria-hidden="true" />{entry.lessons} buổi</span>
        </div>
    )
}

export function TeacherClassesPage({ attendanceTarget }: {
    attendanceTarget?: { session: TeacherSessionRecord; preview: boolean }
} = {}) {
    const { classes: storedClasses, setClasses } = useTeacherClassPreview()
    const { newStudents } = useTeacherStudentPreview()
    const newCount = (id: string) => newStudents.filter(student => student.classId === id).length
    const classes = storedClasses.map(entry => ({ ...entry, students: entry.students + newCount(entry.id) }))
    const createDialog = useRef<HTMLDialogElement>(null)
    const classHash = useSyncExternalStore(subscribeToClassHash, () => window.location.hash, () => '')
    const [attendanceClasses, setAttendanceClasses] = useState<TeacherAttendanceClass[] | 'failed' | null>(null)
    const [classListRetry, setClassListRetry] = useState(0)
    const skipClassList = Boolean(attendanceTarget)

    useEffect(() => {
        if (skipClassList) return
        const request = new AbortController()
        void getTeacherAttendanceClasses(request.signal).then(result => {
            if (!request.signal.aborted) setAttendanceClasses(result)
        }, () => {
            if (!request.signal.aborted) setAttendanceClasses('failed')
        })
        return () => request.abort()
    }, [skipClassList, classListRetry])

    const targetSession = attendanceTarget?.session
    const realClasses = Array.isArray(attendanceClasses) ? attendanceClasses : []
    const realClass = !targetSession ? realClasses.find(entry => classHash === `#lop-hoc/db-${entry.id}`) : undefined
    const realClassLink = !targetSession && classHash.startsWith('#lop-hoc/db-')
    const sampleClassId = attendanceTarget?.preview ? targetSession?.className.replace(/^Toán\s+/i, '').trim().toLowerCase() : undefined
    const storedClass = classes.find(entry => targetSession ? entry.id === sampleClassId : classHash === `#lop-hoc/${entry.id}`)
    const selectedClass: (Omit<ClassPreview, 'grade'> & { grade?: number }) | undefined = (realClass && {
        id: `db-${realClass.id}`,
        title: realClass.name,
        grade: realClass.grade,
        students: 0,
        lessons: 0,
    }) ?? storedClass ?? (targetSession && {
        id: `attendance-${targetSession.id}`,
        title: targetSession.className,
        grade: targetSession.grade,
        students: 0,
        lessons: 1,
    })
    const createdSessions = classes.flatMap(entry => entry.schedule ?? [])
    const grades = [...new Set([...classGrades, ...realClasses.map(entry => entry.grade)])].sort((a, b) => a - b)

    function retryClassList() {
        setAttendanceClasses(null)
        setClassListRetry(current => current + 1)
    }

    function createClass({ title, grade, capacity, weeklySlots, firstDate, lastDate }: ClassSetup) {
        if (classes.some(entry => entry.grade === grade && searchText(entry.title) === searchText(title))) {
            return 'Tên lớp này đã có trong khối.'
        }
        const id = `moi${classes.length}`
        const firstWeekday = new Date(`${firstDate}T00:00:00Z`).getUTCDay()
        const slots = weeklySlots.map(slot => ({
            ...slot,
            firstOccurrence: addCalendarDays(firstDate, (slot.weekday - firstWeekday + 7) % 7),
            hours: teachingShifts[slot.shift].hours,
        })).sort((first, second) => first.firstOccurrence.localeCompare(second.firstOccurrence) || first.hours[0].localeCompare(second.hours[0]))
        const outside = slots.find(slot => lastDate && slot.firstOccurrence > lastDate)
        if (outside) return `Ngày kết thúc phải bao gồm ít nhất một buổi của lịch ${classWeekdays[outside.weekday]} · ${teachingShifts[outside.shift].label}.`
        const times = slots.flatMap(({ firstOccurrence, hours: [start, end] }) => {
            const firstTime = Date.parse(`${firstOccurrence}T00:00:00Z`)
            const lastTime = Date.parse(`${lastDate || firstOccurrence}T00:00:00Z`)
            const count = Math.floor((lastTime - firstTime) / (7 * 86_400_000)) + 1
            return Array.from({ length: count }, (_, index) => {
                const date = addCalendarDays(firstOccurrence, index * 7)
                return { date, startsAt: `${date}T${start}:00`, endsAt: `${date}T${end}:00`, timeRange: `${start} – ${end}` }
            })
        }).sort((first, second) => first.startsAt.localeCompare(second.startsAt))
        const now = formatCenterDateTime(new Date())
        const schedule = times.map((time, index): ClassSessionPreview => ({
            ...time,
            id: -(createdSessions.length + index + 1), owner: id, className: title, grade,
            teachingWeek: index + 1, week: `Buổi ${index + 1}`, topic: 'Chưa cập nhật nội dung',
            state: now < time.startsAt ? 'upcoming' : now < time.endsAt ? 'live' : 'past',
        }))
        const existing = [...classSessionRecords, ...createdSessions, ...teacherWeeklyPreview.sessions]
        const clash = schedule.find(session => existing.some(other => session.startsAt < other.endsAt && other.startsAt < session.endsAt))
        if (clash) return `Ca học trùng lịch đã có vào ${formatLessonDate(clash.date)}.`
        setClasses(current => [...current, {
            id, title, grade, capacity, students: 0, lessons: schedule.length, schedule,
            topic: slots.map(({ weekday, shift, hours }) => `${classWeekdays[weekday]} · ${teachingShifts[shift].label} · ${hours.join(' – ')}`).join(' / '),
            live: schedule.some(session => session.state === 'live'),
        }])
        window.location.assign(`#lop-hoc/${id}`)
        return undefined
    }

    function addStudents(classId: string, selection: string[]) {
        setClasses(current => {
            const target = current.find(entry => entry.id === classId)
            const names = [...new Set(selection)]
            if (!target || !names.length || target.students + newCount(classId) + names.length > (target.capacity ?? 85)) return current
            const eligible = availableStudents(current, target.grade)
            if (names.some(name => !eligible.includes(name))) return current
            return current.map(entry => entry.id === target.id ? {
                ...entry,
                students: entry.students + names.length,
                addedStudents: [...(entry.addedStudents ?? []), ...names],
            } : entry)
        })
    }

    return (
        <main id="teacher-classes-view" className={styles.page}>
            <header className={styles.banner}>
                {selectedClass ? (
                    <>
                        <div className={styles.detailTitle}>
                            <nav className={styles.title} aria-label="Vị trí trong Lớp học">
                                {attendanceTarget ? <Link className={styles.title} href="/teacher-classes">
                                    <span className={styles.pageIcon}><BookOpen size={18} aria-hidden="true" /></span>Lớp học
                                </Link> : <a className={styles.title} href="#lop-hoc">
                                    <span className={styles.pageIcon}><BookOpen size={18} aria-hidden="true" /></span>Lớp học
                                </a>}
                                {selectedClass.grade !== undefined && <><span className={styles.separator} aria-hidden="true" /><span>Khối {selectedClass.grade}</span></>}
                                <span className={styles.separator} aria-hidden="true" /><h1 aria-current="page">{selectedClass.title}</h1>
                            </nav>
                            {selectedClass.live && <span className={styles.sessionStatus} data-state="live">Đang diễn ra</span>}
                        </div>
                        <button type="button" className={styles.button} disabled>
                            <Settings size={16} aria-hidden="true" />Cài đặt lớp
                        </button>
                    </>
                ) : (
                    <>
                        <div className={styles.title}>
                            <span className={styles.pageIcon}><BookOpen size={18} aria-hidden="true" /></span>
                            <h1>Lớp học</h1>
                        </div>
                        <button className={`${styles.button} ${overview.create}`} type="button" onClick={() => createDialog.current?.showModal()}>
                            <Plus size={16} aria-hidden="true" />Tạo lớp học
                        </button>
                    </>
                )}
            </header>
            {selectedClass ? (
                <TeacherClassDetail key={`${selectedClass.id}:${targetSession?.id ?? ''}`} classId={selectedClass.id} title={selectedClass.title} grade={selectedClass.grade}
                    total={selectedClass.students} capacity={selectedClass.capacity ?? 85} added={selectedClass.addedStudents ?? []}
                    createdSessions={createdSessions} classSchedule={selectedClass.schedule}
                    initialAttendance={targetSession} attendanceClassId={realClass?.id} liveOnly={Boolean(realClass) || attendanceTarget?.preview === false}
                    attendanceCandidates={classes.filter(entry => entry.id !== selectedClass.id && entry.grade === selectedClass.grade).flatMap(entry => [
                        ...(classStudentPreview[entry.id] ?? []).map(student => student.name),
                        ...(entry.addedStudents ?? []),
                    ].map(name => ({ name, className: entry.title })))}
                    available={storedClass ? availableStudents(classes, storedClass.grade) : []} onAdd={names => addStudents(selectedClass.id, names)} />
            ) : (
                <>
                    {!attendanceClasses && <p className="class-card class-empty" role="status">Đang tải danh sách lớp…</p>}
                    {attendanceClasses === 'failed' && (
                        <div className="class-card">
                            <p role="alert">Không tải được danh sách lớp từ hệ thống.</p>
                            <button type="button" className="class-button" onClick={retryClassList}>Tải lại danh sách lớp</button>
                        </div>
                    )}
                    {realClassLink && Array.isArray(attendanceClasses) && <p className="class-card class-empty" role="alert">Không tìm thấy lớp học.</p>}
                    {!realClassLink && grades.map(grade => {
                        const realEntries = realClasses.filter(entry => entry.grade === grade)
                        const entries = classes
                            .filter(entry => entry.grade === grade)
                            .sort((first, second) => Number(Boolean(second.live)) - Number(Boolean(first.live)))
                        return (
                            <TeacherClassGroup key={grade} grade={grade} count={realEntries.length + entries.length}>
                                {realEntries.map(entry => (
                                    <li key={`db-${entry.id}`}>
                                        <a className={overview.tile} href={`#lop-hoc/db-${entry.id}`}>
                                            <div className={overview.tileHead}><h3>{entry.name}</h3></div>
                                            <div className={overview.tileFooter}>
                                                <span className={overview.stats}>Điểm danh</span>
                                                <span className={overview.arrow}><ArrowRight size={15} aria-hidden="true" /></span>
                                            </div>
                                        </a>
                                    </li>
                                ))}
                                {entries.map(entry => (
                                    <li key={entry.id}>
                                        <a className={`${overview.tile} ${entry.live ? overview.liveTile : ''}`} href={`#lop-hoc/${entry.id}`} aria-label={entry.title}>
                                            <div className={overview.tileHead}>
                                                <div><h3>{entry.title}</h3><p>Lớp mẫu{entry.topic ? ` · ${entry.topic}` : ''}</p></div>
                                                {entry.live && <span className={overview.live}>Đang diễn ra</span>}
                                            </div>
                                            <div className={overview.tileFooter}>
                                                <ClassStats entry={entry} />
                                                <span className={overview.arrow}><ArrowRight size={15} aria-hidden="true" /></span>
                                            </div>
                                        </a>
                                    </li>
                                ))}
                            </TeacherClassGroup>
                        )
                    })}
                    {realClassLink && <a href="#lop-hoc" className="class-button">Về danh sách lớp</a>}
                </>
            )}
            <TeacherCreateClassDialog dialog={createDialog} onCreate={createClass} />
        </main>
    )
}
