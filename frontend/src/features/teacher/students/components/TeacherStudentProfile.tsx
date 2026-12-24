import { useEffect, useRef, useState } from 'react'
import {
    ChevronRight,
    CalendarDays,
    ChartNoAxesColumn,
    BookOpen,
    FileText,
    MessageSquare,
    Phone,
    TriangleAlert,
    UserRound,
    KeyRound,
    X,
} from 'lucide-react'
import type { StudentPreview } from '../types/studentPreview'
import { useTeacherAccess } from '../../../../components/layout/teacher/TeacherAccess'
import { TeacherStudentAccount } from './TeacherStudentAccount'
import { TeacherStudentAttendance } from './TeacherStudentAttendance'
import { TeacherStudentDetails } from './TeacherStudentDetails'
import { TeacherStudentEnrollment } from './TeacherStudentEnrollment'
import { TeacherStudentResults } from './TeacherStudentResults'
import profileStyles from './teacherStudentProfileClasses'

export function TeacherStudentProfile({ profile, onClose, onPhoneChanged, start = 'history', onRefresh }: {
    profile: StudentPreview; onClose: () => void; onPhoneChanged?: (phone: string) => void
    start?: 'history' | 'details' | 'note'; onRefresh?: () => void
}) {
    const profileDialog = useRef<HTMLDialogElement>(null)
    const accounts = useTeacherAccess()?.accounts
    const [requestedTab, setProfileTab] = useState<'history' | 'notes' | 'account' | 'class' | 'results'>(start === 'history' ? 'history' : 'notes')
    const profileTab = requestedTab === 'account' && !accounts ? 'history' : requestedTab
    if (profileTab !== requestedTab) setProfileTab(profileTab)
    const [openedDetails, setOpenedDetails] = useState(start !== 'history')
    function selectTab(tab: typeof profileTab) {
        if (tab === 'notes') setOpenedDetails(true)
        setProfileTab(tab)
    }
    const [expanded, setExpanded] = useState(false)
    const tabs = [
        { id: 'history', label: profile.studentId ? 'Chuyên cần' : 'Lịch sử học', icon: CalendarDays },
        { id: 'notes', label: profile.studentId ? 'Thông tin' : 'Nhận xét', icon: profile.studentId ? UserRound : MessageSquare },
        { id: 'class', label: 'Lớp học', icon: BookOpen },
        { id: 'results', label: 'Học tập', icon: ChartNoAxesColumn },
        { id: 'account', label: 'Tài khoản', icon: KeyRound },
    ] as const
    const visibleTabs = profile.studentId ? tabs.filter(tab => tab.id !== 'account' || accounts) : tabs.slice(0, 2)
    useEffect(() => {
        profileDialog.current?.showModal()
    }, [])
    return (
        <dialog
            ref={profileDialog}
            className={'lesson-dialog ' + profileStyles.studentProfile}
            id="teacher-class-student-profile"
            closedby="any"
            aria-labelledby="class-profile-title"
            onClose={onClose}
        >
            <header className="dialog-head">
                <span className="dialog-avatar">
                    <UserRound aria-hidden="true" />
                </span>
                <div>
                    <h2 id="class-profile-title">{profile.name}</h2>
                    <p className="profile-meta">
                        {profile.meta}
                        {profile.alert && (
                            <span className="profile-alert">
                                <TriangleAlert aria-hidden="true" />
                                Cần chú ý
                            </span>
                        )}
                    </p>
                </div>
                <form method="dialog">
                    <button type="submit" className="dialog-close" aria-label="Đóng hồ sơ" autoFocus>
                        <X aria-hidden="true" />
                    </button>
                </form>
            </header>
            <div className="dialog-body">
                {!profile.studentId && <dl className="profile-facts">
                    <div>
                        <dt>
                            <CalendarDays aria-hidden="true" />
                            Chuyên cần
                        </dt>
                        <dd>{profile.present.includes('/') ? `${profile.percent}%` : '—'}</dd>
                    </div>
                    <div>
                        <dt>
                            <ChartNoAxesColumn aria-hidden="true" />
                            Điểm TB
                        </dt>
                        <dd>{profile.score}</dd>
                    </div>
                    <div>
                        <dt>
                            <BookOpen aria-hidden="true" />
                            Học bù
                        </dt>
                        <dd>{profile.other}</dd>
                    </div>
                </dl>}
                <div className="profile-contact">
                    {profile.phone && <p><Phone aria-hidden="true" /><span><strong>Học sinh:</strong> {profile.phone}</span></p>}
                    <p>
                        <Phone aria-hidden="true" />
                        <span>
                            <strong>Phụ huynh:</strong> {profile.guardian || 'Chưa cập nhật'}
                        </span>
                    </p>
                    {!profile.studentId && <p>
                        <FileText aria-hidden="true" />
                        <span>
                            <strong>Ghi chú:</strong> {profile.note}
                        </span>
                    </p>}
                </div>
                <div
                    className="profile-tabs"
                    data-account={profile.studentId ? '' : undefined}
                    role="tablist"
                    aria-label="Thông tin học sinh"
                    onKeyDown={(event) => {
                        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
                        event.preventDefault()
                        const current = visibleTabs.findIndex(tab => tab.id === profileTab)
                        const offset = event.key === 'ArrowRight' ? 1 : -1
                        const position = event.key === 'Home' ? 0 : event.key === 'End' ? visibleTabs.length - 1 :
                            (current + offset + visibleTabs.length) % visibleTabs.length
                        const next = visibleTabs[position].id
                        selectTab(next)
                        event.currentTarget.querySelector<HTMLButtonElement>(`#class-profile-${next}`)?.focus()
                    }}
                >
                    {visibleTabs.map(({ id, label, icon: Icon }) => <button key={id}
                        id={`class-profile-${id}`} type="button" role="tab" aria-selected={profileTab === id}
                        tabIndex={profileTab === id ? 0 : -1} onClick={() => selectTab(id)}>
                        <Icon aria-hidden="true" />{label}
                    </button>)}
                </div>
                <div role="tabpanel" aria-labelledby={`class-profile-${profileTab}`} tabIndex={0}>
                    {profile.studentId && openedDetails && <div hidden={profileTab !== 'notes'}>
                        <TeacherStudentDetails key={profile.studentId} studentId={profile.studentId} focusNote={start === 'note'}
                            onRefresh={onRefresh} />
                    </div>}
                    {profileTab === 'results' && profile.studentId ? <TeacherStudentResults key={profile.studentId} studentId={profile.studentId} /> :
                    profileTab === 'class' && profile.studentId ? <TeacherStudentEnrollment key={profile.studentId} studentId={profile.studentId} onRefresh={onRefresh} /> :
                    profileTab === 'account' && profile.studentId ? <TeacherStudentAccount key={profile.studentId} studentId={profile.studentId} onPhoneChanged={onPhoneChanged} /> :
                    profileTab === 'history' && profile.studentId ? <TeacherStudentAttendance key={profile.studentId} studentId={profile.studentId} /> :
                    profileTab === 'history' ? (
                        <>
                            <ul className="roster-records profile-records">
                                {profile.records
                                    .slice(0, expanded ? undefined : 3)
                                    .map(([title, grade, status], index) => (
                                        <li key={index}>
                                            <span className="profile-record-label">{title}</span>
                                            <span
                                                className="profile-record-score"
                                                data-empty={grade === '—' ? '' : undefined}
                                            >
                                                {grade}
                                            </span>
                                            <span
                                                className="roster-record-state"
                                                data-status={
                                                    status === 'Có mặt'
                                                        ? 'present'
                                                        : status === 'Vắng'
                                                          ? 'absent'
                                                          : 'pending'
                                                }
                                            >
                                                {status}
                                            </span>
                                        </li>
                                    ))}
                                {!profile.records.length && (
                                    <li className="class-empty">Chưa có lịch sử điểm danh mẫu.</li>
                                )}
                            </ul>
                            {profile.records.length > 3 && (
                                <button
                                    className="profile-more"
                                    type="button"
                                    aria-expanded={expanded}
                                    onClick={() => setExpanded((value) => !value)}
                                >
                                    {expanded ? 'Thu gọn lịch sử' : 'Xem đầy đủ lịch sử'}
                                    <ChevronRight aria-hidden="true" />
                                </button>
                            )}
                        </>
                    ) : profile.studentId ? null : (
                        <p className="profile-panel-copy">
                            {profile.note === 'Chưa có ghi chú' ? 'Chưa có nhận xét.' : profile.note}
                        </p>
                    )}
                </div>
            </div>
        </dialog>
    )
}
