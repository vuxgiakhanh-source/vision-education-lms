import './TeacherClassStudents.css'
import { ChevronRight, CalendarDays, ChartNoAxesColumn, BookOpen, FileText, MessageSquare, Phone, Plus, Search, TriangleAlert, UserPlus, UserRound, Users, X } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { searchText } from '../../../../../lib/text'
import type { StudentPreview } from '../types/studentPreview'

const sortOptions = [
    ['name-asc', 'Tên A–Z'], ['name-desc', 'Tên Z–A'],
    ['percent-desc', 'Chuyên cần cao trước'], ['percent-asc', 'Chuyên cần thấp trước'],
    ['score-desc', 'Điểm TB cao trước'], ['score-asc', 'Điểm TB thấp trước'],
]
const studentNames = new Intl.Collator('vi')

type Props = {
    title: string
    grade: number
    total: number
    capacity: number
    students: StudentPreview[]
    available: string[]
    onAdd: (names: string[]) => void
}

export function TeacherClassStudents({ title, grade, total, capacity, students, available, onAdd }: Props) {
    const [query, setQuery] = useState('')
    const [sort, setSort] = useState('')
    const [profile, setProfile] = useState<StudentPreview>()
    const [profileTab, setProfileTab] = useState<'history' | 'notes'>('history')
    const [expanded, setExpanded] = useState(false)
    const [selection, setSelection] = useState<string[]>([])
    const add = useRef<HTMLDialogElement>(null)
    const profileDialog = useRef<HTMLDialogElement>(null)
    const selected = available.filter(name => selection.includes(name))
    const seats = Math.max(capacity - total, 0)
    const listed = students.filter(student => searchText(student.name).includes(searchText(query)))
    if (sort) {
        const [key, order] = sort.split('-')
        listed.sort((left, right) => {
            const direction = order === 'asc' ? 1 : -1
            if (key === 'name') {
                return direction * (studentNames.compare(left.name.split(' ').at(-1)!, right.name.split(' ').at(-1)!) || studentNames.compare(left.name, right.name))
            }
            const value = (student: StudentPreview) => key === 'score' ? Number(student.score.replace(',', '.')) : student.present.includes('/') ? student.percent : NaN
            const a = value(left)
            const b = value(right)
            if (Number.isNaN(a)) return Number.isNaN(b) ? 0 : 1
            if (Number.isNaN(b)) return -1
            return direction * (a - b)
        })
    }

    useEffect(() => {
        if (profile) profileDialog.current?.showModal()
    }, [profile])

    function addStudent(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (!selected.length || selected.length > seats) return
        onAdd(selected)
        setQuery('')
        add.current?.close()
    }

    return (
        <div className="class-card student-roster-card">
            <div className="class-card-head">
                <div>
                    <h2><Users aria-hidden="true" />Danh sách học sinh ({total})</h2>
                    <p className="class-meta">{listed.length} hồ sơ mẫu · Lớp {title}</p>
                </div>
                <div className="roster-toolbar">
                    <label className="class-search"><Search aria-hidden="true" /><input type="search" aria-label="Tìm học sinh theo tên" placeholder="Tìm học sinh theo tên" value={query} onChange={event => setQuery(event.target.value)} /></label>
                    <label className="roster-sort">Sắp xếp<select value={sort} onChange={event => setSort(event.target.value)}>
                        <option value="">Mặc định</option>
                        {sortOptions.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                    </select></label>
                    <button className="class-button class-primary" type="button" onClick={() => add.current?.showModal()}><Plus aria-hidden="true" />Thêm học sinh</button>
                </div>
            </div>
            <div className="roster-columns" aria-hidden="true"><span>Học sinh</span><span>Chuyên cần</span><span>Điểm TB</span><span /></div>
            <ul className="roster-list">
                {listed.map(student => (
                    <li key={student.name}>
                        <button className="roster-item roster-summary" type="button" data-gender={student.gender} aria-haspopup="dialog" onClick={() => {
                            setProfileTab('history')
                            setExpanded(false)
                            setProfile(student)
                        }}>
                            <span className="roster-name"><span className="class-row-icon"><UserRound aria-hidden="true" /></span><strong>{student.name}</strong></span>
                            <span className="roster-meter"><strong>{student.present}</strong>{student.present.includes('/') && <span className="roster-meter-line"><progress aria-label="Chuyên cần" max={100} value={student.percent} /><span>{student.percent}%</span></span>}</span>
                            <span className="roster-score" title="Điểm trung bình mẫu">{student.score}</span>
                            <span className="roster-chevron"><ChevronRight aria-hidden="true" /></span>
                        </button>
                    </li>
                ))}
                {!listed.length && <li className="class-empty">{query ? 'Không tìm thấy học sinh phù hợp.' : 'Lớp chưa có học sinh.'}</li>}
            </ul>
            <dialog ref={add} className="lesson-dialog" aria-labelledby="class-add-student-title" onClose={() => setSelection([])}>
                <header className="dialog-head"><span className="dialog-avatar"><UserPlus aria-hidden="true" /></span><div><h2 id="class-add-student-title">Thêm học sinh</h2><p className="class-meta">Khối {grade} · Lớp {title} · {total}/{capacity} học sinh</p></div></header>
                <form onSubmit={addStudent}>
                    <div className="dialog-body">
                        <fieldset className="class-student-selection">
                            <legend>Học sinh chưa xếp lớp</legend>
                            {seats === 0 ? <p className="class-empty">Lớp đã đủ học sinh.</p> : available.length ? (
                                <div className="class-student-options">
                                    {available.map(name => (
                                        <label key={name}>
                                            <input type="checkbox" checked={selected.includes(name)}
                                                disabled={!selected.includes(name) && selected.length >= seats}
                                                onChange={event => {
                                                    const checked = event.target.checked
                                                    setSelection(current => checked ? [...current, name] : current.filter(item => item !== name))
                                                }} />
                                            {name}
                                        </label>
                                    ))}
                                </div>
                            ) : <p className="class-empty">Không có học sinh chưa xếp lớp trong khối này.</p>}
                        </fieldset>
                    </div>
                    <footer className="dialog-footer">
                        <p className="class-meta class-student-count" aria-live="polite">Đã chọn {selected.length} học sinh</p>
                        <button className="class-button" type="button" onClick={() => add.current?.close()}>Hủy</button>
                        <button className="class-button class-primary" type="submit" disabled={!selected.length || selected.length > seats}>Thêm vào lớp</button>
                    </footer>
                </form>
            </dialog>
            <dialog ref={profileDialog} className="lesson-dialog" id="teacher-class-student-profile" closedby="any" aria-labelledby="class-profile-title" onClose={() => setProfile(undefined)}>
                {profile && <>
                    <header className="dialog-head">
                        <span className="dialog-avatar"><UserRound aria-hidden="true" /></span>
                        <div><h2 id="class-profile-title">{profile.name}</h2><p className="profile-meta">{profile.meta}{profile.alert && <span className="profile-alert"><TriangleAlert aria-hidden="true" />Cần chú ý</span>}</p></div>
                        <form method="dialog"><button type="submit" className="dialog-close" aria-label="Đóng hồ sơ" autoFocus><X aria-hidden="true" /></button></form>
                    </header>
                    <div className="dialog-body">
                        <dl className="profile-facts">
                            <div><dt><CalendarDays aria-hidden="true" />Chuyên cần</dt><dd>{profile.present.includes('/') ? `${profile.percent}%` : '—'}</dd></div>
                            <div><dt><ChartNoAxesColumn aria-hidden="true" />Điểm TB</dt><dd>{profile.score}</dd></div>
                            <div><dt><BookOpen aria-hidden="true" />Học bù</dt><dd>{profile.other}</dd></div>
                        </dl>
                        <div className="profile-contact">
                            <p><Phone aria-hidden="true" /><span><strong>Phụ huynh:</strong> {profile.guardian}</span></p>
                            <p><FileText aria-hidden="true" /><span><strong>Ghi chú:</strong> {profile.note}</span></p>
                        </div>
                        <div className="profile-tabs" role="tablist" aria-label="Thông tin học sinh" onKeyDown={event => {
                            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
                            event.preventDefault()
                            const next = event.key === 'Home' ? 'history' : event.key === 'End' ? 'notes' : profileTab === 'history' ? 'notes' : 'history'
                            setProfileTab(next)
                            event.currentTarget.querySelector<HTMLButtonElement>(`#class-profile-${next}`)?.focus()
                        }}>
                            <button id="class-profile-history" type="button" role="tab" aria-selected={profileTab === 'history'} tabIndex={profileTab === 'history' ? 0 : -1} onClick={() => setProfileTab('history')}><CalendarDays aria-hidden="true" />Lịch sử học</button>
                            <button id="class-profile-notes" type="button" role="tab" aria-selected={profileTab === 'notes'} tabIndex={profileTab === 'notes' ? 0 : -1} onClick={() => setProfileTab('notes')}><MessageSquare aria-hidden="true" />Nhận xét</button>
                        </div>
                        <div role="tabpanel" aria-labelledby={`class-profile-${profileTab}`} tabIndex={0}>
                            {profileTab === 'history' ? <>
                                <ul className="roster-records profile-records">
                                    {profile.records.slice(0, expanded ? undefined : 3).map(([title, grade, status], index) => <li key={index}>
                                        <span className="profile-record-label">{title}</span>
                                        <span className="profile-record-score" data-empty={grade === '—' ? '' : undefined}>{grade}</span>
                                        <span className="roster-record-state" data-status={status === 'Có mặt' ? 'present' : status === 'Vắng' ? 'absent' : 'pending'}>{status}</span>
                                    </li>)}
                                    {!profile.records.length && <li className="class-empty">Chưa có lịch sử điểm danh mẫu.</li>}
                                </ul>
                                {profile.records.length > 3 && <button className="profile-more" type="button" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>{expanded ? 'Thu gọn lịch sử' : 'Xem đầy đủ lịch sử'}<ChevronRight aria-hidden="true" /></button>}
                            </> : <p className="profile-panel-copy">{profile.note === 'Chưa có ghi chú' ? 'Chưa có nhận xét.' : profile.note}</p>}
                        </div>
                    </div>
                </>}
            </dialog>
        </div>
    )
}
