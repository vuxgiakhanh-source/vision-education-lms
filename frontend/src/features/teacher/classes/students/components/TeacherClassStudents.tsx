import { TeacherStudentProfile } from '../../../students/components/TeacherStudentProfile'
import './TeacherClassStudents.css'
import { previewStatus, TeacherStudentStatus } from '../../../students/components/TeacherStudentStatus'
import { ChevronRight, Plus, Search, UserPlus, UserRound, Users } from 'lucide-react'
import { useRef, useState, type FormEvent } from 'react'
import { searchText } from '../../../../../lib/text'
import type { StudentPreview } from '../../../students/types/studentPreview'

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
    const [selection, setSelection] = useState<string[]>([])
    const add = useRef<HTMLDialogElement>(null)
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
            <div className="roster-columns" aria-hidden="true"><span>Học sinh</span><span>Chuyên cần</span><span>Điểm TB</span><span>Tình trạng</span><span /></div>
            <ul className="roster-list">
                {listed.map(student => (
                    <li key={student.phone ?? student.name}>
                        <button className="roster-item roster-summary" type="button" data-gender={student.gender} aria-haspopup="dialog" onClick={() => setProfile(student)}>
                            <span className="roster-name"><span className="class-row-icon"><UserRound aria-hidden="true" /></span><strong>{student.name}</strong></span>
                            <span className="roster-meter"><strong>{student.present}</strong>{student.present.includes('/') && <span className="roster-meter-line"><progress aria-label="Chuyên cần" max={100} value={student.percent} /><span>{student.percent}%</span></span>}</span>
                            <span className="roster-score" title="Điểm trung bình mẫu">{student.score}</span>
                            <span className="roster-status"><TeacherStudentStatus status={previewStatus(student)} /></span>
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
            {profile && <TeacherStudentProfile profile={profile} onClose={() => setProfile(undefined)} />}
        </div>
    )
}
