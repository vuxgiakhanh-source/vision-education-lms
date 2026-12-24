import { DialogHead } from '../../../../components/DialogHead'
import { useEffect, useRef, useState } from 'react'
import { CalendarDays, ChartNoAxesColumn, BookOpen, Phone, TriangleAlert, UserRound, KeyRound } from 'lucide-react'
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
    const tabs = [
        { id: 'history', label: 'Chuyên cần', icon: CalendarDays },
        { id: 'notes', label: 'Thông tin', icon: UserRound },
        { id: 'class', label: 'Lớp học', icon: BookOpen },
        { id: 'results', label: 'Học tập', icon: ChartNoAxesColumn },
        { id: 'account', label: 'Tài khoản', icon: KeyRound },
    ] as const
    const visibleTabs = tabs.filter(tab => tab.id !== 'account' || accounts)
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
            <DialogHead icon={UserRound} title={profile.name} id="class-profile-title" closeLabel="Đóng hồ sơ" focusClose
                note={<span className="profile-meta">
                        {profile.meta}
                        {profile.alert && (
                            <span className="profile-alert">
                                <TriangleAlert aria-hidden="true" />
                                Cần chú ý
                            </span>
                        )}
                    </span>} />
            <div className="dialog-body">
                <div className="profile-contact">
                    {profile.phone && <p><Phone aria-hidden="true" /><span><strong>Học sinh:</strong> {profile.phone}</span></p>}
                    <p>
                        <Phone aria-hidden="true" />
                        <span>
                            <strong>Phụ huynh:</strong> {profile.guardian || 'Chưa cập nhật'}
                        </span>
                    </p>
                </div>
                <div
                    className="profile-tabs"
                    data-account=""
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
                    {openedDetails && <div hidden={profileTab !== 'notes'}>
                        <TeacherStudentDetails key={profile.studentId} studentId={profile.studentId} focusNote={start === 'note'}
                            onRefresh={onRefresh} />
                    </div>}
                    {profileTab === 'history' && <TeacherStudentAttendance key={profile.studentId} studentId={profile.studentId} />}
                    {profileTab === 'class' && <TeacherStudentEnrollment key={profile.studentId} studentId={profile.studentId} onRefresh={onRefresh} />}
                    {profileTab === 'results' && <TeacherStudentResults key={profile.studentId} studentId={profile.studentId} />}
                    {profileTab === 'account' && <TeacherStudentAccount key={profile.studentId} studentId={profile.studentId} onPhoneChanged={onPhoneChanged} />}
                </div>
            </div>
        </dialog>
    )
}
