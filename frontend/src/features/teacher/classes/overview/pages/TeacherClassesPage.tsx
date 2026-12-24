'use client'

import { teacherClassPanels } from '../../components/teacherClassPanelClasses'
import { classPanels } from '../../../../../components/materials/materialWorkspace'
import Link from 'next/link'
import { useRef, useState, useSyncExternalStore } from 'react'
import { ArrowRight, BookOpen, FileText, GraduationCap, Plus, Settings, Users, RotateCcw } from 'lucide-react'
import { isAxiosError } from 'axios'
import { useTeacherClassList } from '../useTeacherClassList'
import { createTeacherClass, type EndClassResult, restoreTeacherClass } from '../services/teacherClassesService'
import { useAuthProfile } from '../../../../auth/guards/AuthGuard'
import { TeacherClassDetail } from '../../components/TeacherClassDetail'
import { useTeacherClassPreview } from '../../components/TeacherClassPreviewProvider'
import { useTeacherStudentPreview } from '../../../students/components/TeacherStudentPreviewProvider'
import { TeacherCreateClassDialog } from '../../create/components/TeacherCreateClassDialog'
import { classGrades, type ClassSetup } from '../../create/types/classSetup'
import { classStudentPreview, studentsWithoutClass } from '../../../students/mock/teacherClassStudents.mock'
import type { ClassPreview } from '../../types/classPreview'
import type { TeacherSessionRecord } from '../../../sessions/types/teacherSessionTypes'
import styles from '../../components/teacherClassesPageClasses'
import { TeacherPromotionDialog } from '../../promotion/components/TeacherPromotionDialog'
import { TeacherClassGroup } from '../components/TeacherClassGroup'
import { TeacherClassSettingsDialog } from '../components/TeacherClassSettingsDialog'
import overview from '../components/teacherClassOverviewClasses'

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
    const role = useAuthProfile()?.role
    const canManage = role === 'teacher'
    // Trợ giảng sửa lớp mình phụ trách (người dùng chốt 23/12), trừ tạo lớp, chuyển khối và đổi trợ giảng.
    const canEditClass = canManage || role === 'teaching_assistant'
    const createDialog = useRef<HTMLDialogElement>(null)
    const classHash = useSyncExternalStore(subscribeToClassHash, () => window.location.hash, () => '')
    const [endedNotice, setEndedNotice] = useState<{ classId: number; result: EndClassResult }>()
    const [restoreState, setRestoreState] = useState<{ classId: number; busy?: boolean; text?: string; failed?: boolean }>()
    const [promoting, setPromoting] = useState(false)
    const [promotedNotice, setPromotedNotice] = useState('')
    const allowSamples = process.env.NODE_ENV === 'development'
    const [showSamples, setShowSamples] = useState(false)
    const skipClassList = Boolean(attendanceTarget)

    const { attendanceClasses, classListFailed, retryClassList, refreshClasses } = useTeacherClassList(skipClassList)
    const targetSession = attendanceTarget?.session
    const realClasses = Array.isArray(attendanceClasses) ? attendanceClasses : []
    const realClass = !targetSession ? realClasses.find(entry => classHash === `#lop-hoc/db-${entry.id}`) : undefined
    const realClassLink = !targetSession && classHash.startsWith('#lop-hoc/db-')
    const sampleClassId = attendanceTarget?.preview ? targetSession?.className.replace(/^Toán\s+/i, '').trim().toLowerCase() : undefined
    const storedClass = !allowSamples ? undefined : classes.find(entry => targetSession ? entry.id === sampleClassId : classHash === `#lop-hoc/${entry.id}`)
    const selectedClass: (Omit<ClassPreview, 'grade'> & { grade?: number }) | undefined = (realClass && {
        id: `db-${realClass.id}`,
        title: realClass.name,
        grade: realClass.grade,
        students: realClass.students,
        lessons: realClass.lessons,
        capacity: realClass.capacity,
        live: realClass.status === 'live',
    }) ?? storedClass ?? (targetSession && {
        id: `attendance-${targetSession.id}`,
        title: targetSession.className,
        grade: targetSession.grade,
        students: 0,
        lessons: 1,
    })
    const createdSessions = classes.flatMap(entry => entry.schedule ?? [])
    const grades = [...new Set([...classGrades, ...realClasses.map(entry => entry.grade)])].sort((a, b) => b - a)

    async function createClass(setup: ClassSetup) {
        try {
            const id = await createTeacherClass(setup)
            retryClassList()
            window.location.hash = `lop-hoc/db-${id}`
        } catch (error) {
            const detail = isAxiosError(error) ? error.response?.data?.detail : null
            if (typeof detail === 'string') return detail
            if (Array.isArray(detail)) return 'Kiểm tra lại thông tin lớp và các ca học.'
            refreshClasses()
            return 'Chưa xác nhận được kết quả. Kiểm tra danh sách lớp trước khi thử lại.'
        }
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
        <main id="teacher-classes-view" className={[styles.page, classPanels, teacherClassPanels].join(' ')}>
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
                            {realClass?.status === 'ended' && <span className={styles.sessionStatus} data-state="past">Đã kết thúc</span>}
                        </div>
                        {canEditClass && realClass?.status === 'ended' ? <button type="button" className={styles.button}
                            disabled={restoreState?.classId === realClass.id && restoreState.busy} onClick={async () => {
                                if (!window.confirm('Mở lại lớp ' + realClass.name + '? Học sinh của lớp lúc kết thúc được đưa về lớp và các buổi chưa diễn ra được xếp lại. Lượt đổi buổi đã hủy khi kết thúc lớp không tự khôi phục.')) return
                                setRestoreState({ classId: realClass.id, busy: true })
                                try {
                                    const result = await restoreTeacherClass(realClass.id)
                                    setEndedNotice(undefined)
                                    setRestoreState({ classId: realClass.id, text: 'Đã mở lại lớp. Xếp lại ' + result.restored_sessions + ' buổi chưa học và đưa ' + result.returned_students + ' học sinh về lớp' + (result.skipped_sessions ? '. ' + result.skipped_sessions + ' buổi đã qua giờ học không xếp lại' : '') + '.' })
                                    refreshClasses()
                                } catch (failure) {
                                    const detail = isAxiosError(failure) ? failure.response?.data?.detail : null
                                    setRestoreState({ classId: realClass.id, failed: true, text: typeof detail === 'string' ? detail : 'Chưa mở lại được lớp. Kiểm tra kết nối rồi thử lại.' })
                                }
                            }}>
                            <RotateCcw size={16} aria-hidden="true" />Khôi phục lớp
                        </button> : !canEditClass ? null : realClass ? <TeacherClassSettingsDialog key={realClass.id} classroom={realClass} canAssign={canManage}
                            onSaved={refreshClasses}
                            onEnded={result => { setEndedNotice({ classId: realClass.id, result }); refreshClasses() }} /> :
                        <button type="button" className={styles.button} disabled>
                            <Settings size={16} aria-hidden="true" />Cài đặt lớp
                        </button>}
                    </>
                ) : (
                    <>
                        <div className={styles.title}>
                            <span className={styles.pageIcon}><BookOpen size={18} aria-hidden="true" /></span>
                            <h1>Lớp học</h1>
                        </div>
                        {canManage && <div className={overview.headerActions}>
                            <button className={styles.button} type="button" onClick={() => { setPromotedNotice(''); setPromoting(true) }}>
                                <GraduationCap size={16} aria-hidden="true" />Chuyển khối
                            </button>
                            <button className={`${styles.button} ${overview.create}`} type="button" onClick={() => createDialog.current?.showModal()}>
                                <Plus size={16} aria-hidden="true" />Tạo lớp học
                            </button>
                        </div>}
                    </>
                )}
            </header>
            {!skipClassList && classListFailed && Array.isArray(attendanceClasses) && (
                <p role="alert" className="class-card">
                    Chưa cập nhật được danh sách lớp. Đang hiển thị dữ liệu lần tải trước.{' '}
                    <button type="button" className="underline" onClick={refreshClasses}>Thử lại</button>
                </p>
            )}
            {realClass && restoreState?.classId === realClass.id && restoreState.text && (
                <p className="class-card" role={restoreState.failed ? 'alert' : 'status'}>{restoreState.text}</p>
            )}
            {realClass && endedNotice?.classId === realClass.id && (
                <p className="class-card" role="status">
                    Đã kết thúc lớp. Đã hủy {endedNotice.result.cancelled_sessions} buổi chưa học và cập nhật trạng thái cho {endedNotice.result.released_students} học sinh
                    {endedNotice.result.returned_transfers > 0 && `, trả ${endedNotice.result.returned_transfers} lượt đổi buổi của lớp khác về buổi gốc`}.
                </p>
            )}
            {selectedClass ? (
                <TeacherClassDetail key={`${selectedClass.id}:${targetSession?.id ?? ''}:${realClass?.status === 'ended'}`} classId={selectedClass.id} title={selectedClass.title} grade={selectedClass.grade}
                    onRosterChange={refreshClasses}
                    total={selectedClass.students} capacity={selectedClass.capacity ?? 85} added={selectedClass.addedStudents ?? []}
                    createdSessions={createdSessions} classSchedule={selectedClass.schedule}
                    initialAttendance={targetSession} attendanceClassId={realClass?.id} liveOnly={Boolean(realClass) || attendanceTarget?.preview === false}
                    ended={realClass?.status === 'ended'}
                    attendanceCandidates={classes.filter(entry => entry.id !== selectedClass.id && entry.grade === selectedClass.grade).flatMap(entry => [
                        ...(classStudentPreview[entry.id] ?? []).map(student => student.name),
                        ...(entry.addedStudents ?? []),
                    ].map(name => ({ name, className: entry.title })))}
                    available={storedClass ? availableStudents(classes, storedClass.grade) : []} onAdd={names => addStudents(selectedClass.id, names)} />
            ) : (
                <>
                    {promotedNotice && <p className="class-card" role="status">{promotedNotice}</p>}
                    {!attendanceClasses && <p className="class-card class-empty" role="status">Đang tải danh sách lớp…</p>}
                    {attendanceClasses === 'failed' && (
                        <div className="class-card">
                            <p role="alert">Không tải được danh sách lớp từ hệ thống.</p>
                            <button type="button" className="class-button" onClick={retryClassList}>Tải lại danh sách lớp</button>
                        </div>
                    )}
                    {realClassLink && Array.isArray(attendanceClasses) && <p className="class-card class-empty" role="alert">Không tìm thấy lớp học.</p>}
                    {!realClassLink && grades.map(grade => {
                        // Chỉ hiện lớp đang hoạt động (người dùng chốt 24/12); lớp đã kết thúc vẫn mở được qua đường dẫn.
                        const realEntries = realClasses.filter(entry => entry.grade === grade && entry.status !== 'ended')
                        const entries = (allowSamples && showSamples ? classes : [])
                            .filter(entry => entry.grade === grade)
                            .sort((first, second) => Number(Boolean(second.live)) - Number(Boolean(first.live)))
                        // Luôn chia đủ 3 khối 12, 11, 10 như bản mẫu, kể cả khi khối chưa có lớp.
                        const loaded = Array.isArray(attendanceClasses)
                        return (
                            <TeacherClassGroup key={grade} grade={grade} count={realEntries.length + entries.length}
                                action={allowSamples && grade === grades[0] ? (
                                    <button type="button" className={overview.sampleSwitch}
                                        aria-pressed={showSamples} onClick={() => setShowSamples(value => !value)}>
                                        {showSamples ? 'Ẩn lớp mẫu' : 'Hiện lớp mẫu'}
                                    </button>
                                ) : undefined}>
                                {realEntries.map(entry => (
                                    <li key={`db-${entry.id}`}>
                                        <a className={`${overview.tile} ${entry.status === 'live' ? overview.liveTile : ''}`} href={`#lop-hoc/db-${entry.id}`}>
                                            <div className={overview.tileHead}>
                                                <div>
                                                    <h3 title={entry.name}>{entry.name}</h3>
                                                    <p title={entry.schedule.join(' · ') || undefined}>{entry.schedule.length ? entry.schedule.join(' · ') : 'Chưa có lịch'}</p>
                                                </div>
                                                <span className={entry.status === 'live' ? overview.live : overview.state}>
                                                    {({ live: 'Đang diễn ra', active: 'Đang hoạt động', upcoming: 'Sắp khai giảng', ended: 'Đã kết thúc' })[entry.status]}
                                                </span>
                                            </div>
                                            <div className={overview.tileFooter}>
                                                <span className={overview.stats}>
                                                    <span><Users size={15} aria-hidden="true" />{entry.students}/{entry.capacity} học sinh</span>
                                                    <span><FileText size={15} aria-hidden="true" />{entry.lessons} buổi</span>
                                                </span>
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
                                {canManage && loaded && !realEntries.length && !entries.length && (
                                    <li>
                                        <button type="button" className={`${overview.tile} ${overview.emptyTile}`} onClick={() => {
                                            const select = createDialog.current?.querySelector<HTMLSelectElement>('select[name="grade"]')
                                            if (select) select.value = String(grade)
                                            createDialog.current?.showModal()
                                        }}>
                                            <span className={overview.tileHead}><span><strong>Chưa có lớp</strong><span className={overview.emptyNote}>Tạo lớp đầu tiên cho Khối {grade}</span></span></span>
                                            <span className={overview.tileFooter}><span className={overview.stats}><span><Plus size={15} aria-hidden="true" />Tạo lớp học</span></span></span>
                                        </button>
                                    </li>
                                )}
                            </TeacherClassGroup>
                        )
                    })}
                    {realClassLink && <a href="#lop-hoc" className="class-button">Về danh sách lớp</a>}
                </>
            )}
            {promoting && <TeacherPromotionDialog onClose={() => setPromoting(false)} onPromoted={setPromotedNotice} />}
            {canManage && <TeacherCreateClassDialog dialog={createDialog} onCreate={createClass} />}
        </main>
    )
}
