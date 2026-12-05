import { Plus, Search, UserPlus } from 'lucide-react'
import { useRef, useState, type FormEvent } from 'react'
import { searchText } from '../../../../../lib/text'
import type { AttendanceCandidate } from '../types/attendancePreview'

export function TeacherAddAttendanceStudents({ sessionTitle, candidates, onAdd }: {
    sessionTitle: string
    candidates: AttendanceCandidate[]
    onAdd: (students: AttendanceCandidate[]) => void
}) {
    const dialog = useRef<HTMLDialogElement>(null)
    const [query, setQuery] = useState('')
    const [checked, setChecked] = useState<string[]>([])
    const matching = candidates.filter(student => searchText(`${student.name} ${student.className}`).includes(searchText(query)))
    const selected = candidates.filter(student => checked.includes(student.name))

    function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (!selected.length) return
        onAdd(selected)
        dialog.current?.close()
    }

    return (
        <>
            <button type="button" className="class-button class-primary attendance-add-students" onClick={() => dialog.current?.showModal()}>
                <Plus aria-hidden="true" />Thêm học sinh
            </button>
            <dialog className="lesson-dialog attendance-student-dialog" ref={dialog} aria-labelledby="attendance-add-student-title" onClose={() => {
                setQuery('')
                setChecked([])
            }}>
                <header className="dialog-head">
                    <span className="dialog-avatar"><UserPlus aria-hidden="true" /></span>
                    <div><h2 id="attendance-add-student-title">Thêm học sinh vào buổi này</h2><p className="class-meta">{sessionTitle}</p></div>
                </header>
                <form onSubmit={submit}>
                    <div className="dialog-body">
                        <label className="class-search">
                            <Search aria-hidden="true" />
                            <input type="search" aria-label="Tìm theo tên hoặc lớp gốc" placeholder="Tìm theo tên hoặc lớp gốc…" autoFocus
                                value={query} onChange={event => setQuery(event.target.value)} />
                        </label>
                        <fieldset className="class-student-selection">
                            <legend>Học sinh lớp khác</legend>
                            {matching.length ? <div className="class-student-options">
                                {matching.map(student => (
                                    <label key={student.name}>
                                        <input type="checkbox" checked={checked.includes(student.name)} onChange={event => {
                                            const isChecked = event.target.checked
                                            setChecked(current => isChecked ? [...current, student.name] : current.filter(name => name !== student.name))
                                        }} />
                                        <span className="attendance-candidate">
                                            <strong>{student.name}</strong>
                                            <small>Lớp gốc: {student.className}</small>
                                        </span>
                                    </label>
                                ))}
                            </div> : <p className="class-empty">{query ? 'Không tìm thấy học sinh phù hợp.' : 'Không còn học sinh lớp khác để thêm.'}</p>}
                        </fieldset>
                    </div>
                    <footer className="dialog-footer">
                        <p className="class-meta class-student-count" aria-live="polite">Đã chọn {selected.length} học sinh</p>
                        <button className="class-button" type="button" onClick={() => dialog.current?.close()}>Hủy</button>
                        <button className="class-button class-primary" type="submit" disabled={!selected.length}>Thêm vào buổi</button>
                    </footer>
                </form>
            </dialog>
        </>
    )
}
