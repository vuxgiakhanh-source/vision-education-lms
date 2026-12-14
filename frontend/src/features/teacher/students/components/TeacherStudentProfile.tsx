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
    X,
} from 'lucide-react'
import type { StudentPreview } from '../types/studentPreview'
import './TeacherStudentProfile.css'

export function TeacherStudentProfile({ profile, onClose }: { profile: StudentPreview; onClose: () => void }) {
    const profileDialog = useRef<HTMLDialogElement>(null)
    const [profileTab, setProfileTab] = useState<'history' | 'notes'>('history')
    const [expanded, setExpanded] = useState(false)
    useEffect(() => {
        profileDialog.current?.showModal()
    }, [])
    return (
        <dialog
            ref={profileDialog}
            className="lesson-dialog"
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
                <dl className="profile-facts">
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
                </dl>
                <div className="profile-contact">
                        {profile.phone && <p><Phone aria-hidden="true" /><span><strong>Học sinh:</strong> {profile.phone}</span></p>}
                    <p>
                        <Phone aria-hidden="true" />
                        <span>
                            <strong>Phụ huynh:</strong> {profile.guardian || 'Chưa cập nhật'}
                        </span>
                    </p>
                    <p>
                        <FileText aria-hidden="true" />
                        <span>
                            <strong>Ghi chú:</strong> {profile.note}
                        </span>
                    </p>
                </div>
                <div
                    className="profile-tabs"
                    role="tablist"
                    aria-label="Thông tin học sinh"
                    onKeyDown={(event) => {
                        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
                        event.preventDefault()
                        const next =
                            event.key === 'Home'
                                ? 'history'
                                : event.key === 'End'
                                  ? 'notes'
                                  : profileTab === 'history'
                                    ? 'notes'
                                    : 'history'
                        setProfileTab(next)
                        event.currentTarget.querySelector<HTMLButtonElement>(`#class-profile-${next}`)?.focus()
                    }}
                >
                    <button
                        id="class-profile-history"
                        type="button"
                        role="tab"
                        aria-selected={profileTab === 'history'}
                        tabIndex={profileTab === 'history' ? 0 : -1}
                        onClick={() => setProfileTab('history')}
                    >
                        <CalendarDays aria-hidden="true" />
                        Lịch sử học
                    </button>
                    <button
                        id="class-profile-notes"
                        type="button"
                        role="tab"
                        aria-selected={profileTab === 'notes'}
                        tabIndex={profileTab === 'notes' ? 0 : -1}
                        onClick={() => setProfileTab('notes')}
                    >
                        <MessageSquare aria-hidden="true" />
                        Nhận xét
                    </button>
                </div>
                <div role="tabpanel" aria-labelledby={`class-profile-${profileTab}`} tabIndex={0}>
                    {profileTab === 'history' ? (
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
                    ) : (
                        <p className="profile-panel-copy">
                            {profile.note === 'Chưa có ghi chú' ? 'Chưa có nhận xét.' : profile.note}
                        </p>
                    )}
                </div>
            </div>
        </dialog>
    )
}
