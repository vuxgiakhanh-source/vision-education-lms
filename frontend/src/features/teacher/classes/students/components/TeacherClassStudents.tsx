import { DialogHead } from '../../../../../components/DialogHead'
import { TeacherStudentProfile } from '../../../students/components/TeacherStudentProfile'
import { TeacherStudentStatus } from '../../../students/components/TeacherStudentStatus'
import { Eye, Plus, Search, UserPlus, Users } from 'lucide-react'
import { useRef, useState, type FormEvent } from 'react'
import { isAxiosError } from 'axios'
import { rosterIdentities } from '../../../../../components/TeacherRosterIdentity'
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
    students: (StudentPreview & { birthDate?: string | null; absenceReason?: string; scoreWarning?: boolean })[]
    available: { key: string; label: string }[]
    onAdd: (keys: string[]) => void | Promise<void>
    onRefresh: () => void
    canAdd?: boolean
}

export function TeacherClassStudents({ title, grade, total, capacity, students, available, onAdd, onRefresh, canAdd = true }: Props) {
    const [query, setQuery] = useState('')
    const [sort, setSort] = useState('')
    const [opened, setOpened] = useState<StudentPreview>()
    const profile = opened?.studentId ? students.find(s => s.studentId === opened.studentId) : opened
    const [candidateQuery, setCandidateQuery] = useState('')
    const [error, setError] = useState('')
    const [notice, setNotice] = useState('')
    if (opened && !profile) {
        // Danh sách tải lại sau khi cô cho rời lớp, chuyển lớp hoặc cho nghỉ học: em không còn trong lớp nên đóng hồ sơ và báo lại.
        setOpened(undefined)
        setNotice(`Đã cập nhật lớp học của ${opened.name}. Em không còn trong lớp ${title}.`)
    }
    const [busy, setBusy] = useState(false)
    const saving = useRef(false)
    const [selection, setSelection] = useState<string[]>([])
    const add = useRef<HTMLDialogElement>(null)
    const selected = available.filter(item => selection.includes(item.key)).map(item => item.key)
    const candidates = available.filter(item => searchText(item.label).includes(searchText(candidateQuery)))
    // Em đã chọn vẫn giữ khi gõ tìm, nên báo rõ số em đang bị ẩn khỏi danh sách.
    const hiddenSelected = selected.filter(key => !candidates.some(item => item.key === key)).length
    const seats = Math.max(capacity - total, 0)
    const identity = rosterIdentities(students)
    const listed = students.filter(student => searchText([student.name, student.phone,
        student.studentId ? 'HS' + student.studentId : ''].join(' ')).includes(searchText(query)))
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

    async function addStudent(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (!selected.length || selected.length > seats || saving.current || !canAdd) return
        saving.current = true
        setBusy(true)
        try {
            await onAdd(selected)
            setQuery('')
            setNotice(`Đã thêm ${selected.length} học sinh vào lớp.`)
            add.current?.close()
        } catch (err) {
            const detail = isAxiosError(err) ? err.response?.data?.detail : null
            setError(typeof detail === 'string' ? detail : 'Chưa xác nhận được kết quả. Hãy tải lại danh sách.')
        } finally {
            saving.current = false
            setBusy(false)
        }
    }

    return (
        <div className="class-card student-roster-card">
            <div className="class-card-head">
                <div>
                    <h2><Users aria-hidden="true" />Danh sách học sinh ({total})</h2>
                    <p className="class-meta">{`Sĩ số ${total}/${capacity} · ${seats} chỗ trống · Lớp ${title}`}</p>
                    {notice && <p className="class-meta" role="status">{notice}</p>}
                </div>
                <div className="roster-toolbar">
                    <label className="class-search"><Search aria-hidden="true" /><input type="search" aria-label="Tìm học sinh trong lớp" placeholder="Tên, mã hoặc SĐT" value={query} onChange={event => setQuery(event.target.value)} /></label>
                    <label className="roster-sort">Sắp xếp<select value={sort} onChange={event => setSort(event.target.value)}>
                        <option value="">Mặc định</option>
                        {sortOptions.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                    </select></label>
                    <div className="flex items-center gap-[.6rem] justify-self-end">
                        <button className="class-button class-primary" type="button" disabled={!canAdd || !seats}
                            onClick={() => { setNotice(''); add.current?.showModal() }}><Plus aria-hidden="true" />
                            {!canAdd ? 'Lớp không nhận học sinh' : !seats ? 'Lớp đã đầy' : 'Thêm học sinh'}</button>
                    </div>
                </div>
            </div>
            <div className="roster-columns" aria-hidden="true">
                <span>#</span><span>Học sinh</span><span>Chuyên cần</span><span>Điểm trung bình</span><span>Tình trạng</span><span>Thao tác</span>
            </div>
            <ul className="roster-list">
                {listed.map((student, index) => {
                    return (
                        <li key={student.studentId ?? student.phone ?? student.name}>
                            <button className="roster-summary" type="button" aria-haspopup="dialog"
                                onClick={() => { setNotice(''); setOpened(student) }}>
                                <span className="roster-index">{index + 1}</span>
                                {identity(student)}
                                <span className="roster-meter" title={student.absenceReason ?? student.present}>
                                    <span className="roster-label">Chuyên cần </span>
                                    {student.present.includes('/') ? <span className="roster-rate" data-warning={!!student.absenceReason}>{student.percent}%</span> : '—'}
                                </span>
                                <span className="roster-score" data-warning={student.scoreWarning}>
                                    <span className="roster-label">Điểm TB </span>{student.score}
                                </span>
                                <span className="roster-status"><TeacherStudentStatus status={student.alert ? 'Cần theo dõi' : 'Đang học'} /></span>
                                <span className="roster-view" title="Xem hồ sơ"><Eye size={16} aria-hidden="true" /><span className="sr-only">Xem hồ sơ</span></span>
                            </button>
                        </li>
                    )
                })}
                {!listed.length && <li className="class-empty">{query ? 'Không tìm thấy học sinh phù hợp.' : 'Lớp chưa có học sinh.'}</li>}
            </ul>
            <dialog ref={add} className="lesson-dialog" aria-labelledby="class-add-student-title"
                onCancel={event => { if (saving.current) event.preventDefault() }}
                onClose={() => { setSelection([]); setCandidateQuery(''); setError('') }}>
                <DialogHead icon={UserPlus} title="Thêm học sinh" id="class-add-student-title" busy={busy} note={<>Khối {grade} · Lớp {title} · {total}/{capacity} học sinh</>} />
                <form onSubmit={addStudent}>
                    <div className="dialog-body">
                        <fieldset className="class-student-selection" disabled={busy || !!error}>
                            <legend>Học sinh chưa xếp lớp</legend>
                            {!!available.length && <input className="mb-2 w-full rounded-lg border p-2" type="search" aria-label="Tìm học sinh chưa xếp lớp"
                                placeholder="Tìm theo tên, mã hoặc SĐT" value={candidateQuery} onChange={e => setCandidateQuery(e.target.value)} />}
                            {seats === 0 ? <p className="class-empty">Lớp đã đủ học sinh.</p> : available.length ? (
                                <div className="class-student-options">
                                    {!candidates.length && <p>Không tìm thấy học sinh phù hợp.</p>}
                                    {candidates.map(({ key, label }) => (
                                        <label key={key}>
                                            <input type="checkbox" checked={selected.includes(key)}
                                                disabled={!selected.includes(key) && selected.length >= seats}
                                                onChange={event => {
                                                    const checked = event.target.checked
                                                    setSelection(current => checked ? [...current, key] : current.filter(item => item !== key))
                                                }} />
                                            {label}
                                        </label>
                                    ))}
                                </div>
                            ) : <p className="class-empty">Không có học sinh chưa xếp lớp trong khối này.</p>}
                        </fieldset>
                        {error && <p role="alert" className="text-red-800">{error}</p>}
                    </div>
                    <footer className="dialog-footer">
                        <p className="class-meta class-student-count" aria-live="polite">Đã chọn {selected.length} học sinh{hiddenSelected > 0 && `, ${hiddenSelected} em không nằm trong kết quả tìm`}
                            {selected.length > 0 && !error && <button type="button" disabled={busy} className="ml-2 min-h-8 cursor-pointer font-bold text-[#1a4a86] underline-offset-2 hover:underline"
                                onClick={() => setSelection([])}>Bỏ chọn hết</button>}</p>
                        <button className="class-button" type="button" disabled={busy} onClick={() => add.current?.close()}>Hủy</button>
                        {error ? <button className="class-button class-primary" type="button"
                            onClick={() => { add.current?.close(); onRefresh() }}>Tải lại danh sách</button> :
                            <button className="class-button class-primary" type="submit" disabled={busy || !selected.length || selected.length > seats}>{busy ? 'Đang thêm…' : 'Thêm vào lớp'}</button>}
                    </footer>
                </form>
            </dialog>
            {profile && <TeacherStudentProfile profile={profile} onClose={() => setOpened(undefined)}
                onRefresh={onRefresh} onPhoneChanged={onRefresh} />}
        </div>
    )
}
