import { useEffect, useRef, useState, type FormEvent } from 'react'
import { GraduationCap, Info, Layers, Phone, Plus, School, UserPlus, UserRound, Users, X } from 'lucide-react'
import { searchText } from '../../../../lib/text'
import { useTeacherClassPreview } from '../../classes/components/TeacherClassPreviewProvider'
import { useTeacherStudentPreview } from './TeacherStudentPreviewProvider'
import { classGrades } from '../../classes/create/types/classSetup'
import s from './TeacherAddStudentDialog.module.css'

const sampleSchools = ['THPT Nguyễn Trãi', 'THPT Lê Quý Đôn', 'THPT Trần Phú']

export function TeacherAddStudentDialog({ onClose, onAdded }: { onClose: () => void; onAdded: () => void }) {
    const dialog = useRef<HTMLDialogElement>(null)
    const { classes } = useTeacherClassPreview()
    const { newStudents, setNewStudents } = useTeacherStudentPreview()
    const [grade, setGrade] = useState('')
    const [classId, setClassId] = useState('')
    const schools = [...new Set([...sampleSchools, ...newStudents.map((student) => student.school)])]
    const options = classes
        .filter((c) => c.grade === Number(grade))
        .map((c) => ({
            ...c,
            count: c.students + newStudents.filter((student) => student.classId === c.id).length,
            limit: c.capacity ?? 85,
        }))
    useEffect(() => {
        dialog.current?.showModal()
    }, [])

    function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        const form = event.currentTarget
        const data = new FormData(form)
        const value = (field: string) =>
            String(data.get(field) ?? '')
                .trim()
                .replace(/\s+/g, ' ')
        const phone = value('phone')
        const target = options.find((c) => c.id === classId)
        if (newStudents.some((student) => student.phone === phone)) {
            const input = form.elements.namedItem('phone') as HTMLInputElement
            input.setCustomValidity('Số điện thoại này đã được dùng cho một học sinh vừa thêm.')
            input.reportValidity()
            return
        }
        if (classId && (!target || target.count >= target.limit)) return
        const school = schools.find((name) => searchText(name) === searchText(value('school'))) ?? value('school')
        setNewStudents((previous) => [
            {
                name: value('name'),
                phone,
                guardian: value('guardian'),
                school,
                grade: Number(grade),
                classId,
                meta: [target?.title ?? 'Chưa xếp lớp', 'Khối ' + grade, school].join(' · '),
                present: 'Chưa có dữ liệu',
                percent: 0,
                score: '—',
                other: '—',
                alert: false,
                note: 'Chưa có ghi chú',
                records: [],
            },
            ...previous,
        ])
        onAdded()
        dialog.current?.close()
    }

    return (
        <dialog ref={dialog} className={s.dialog} aria-labelledby="new-student-title" onClose={onClose}>
            <form onSubmit={submit} autoComplete="off">
                <div className={s.body}>
                    <header>
                        <UserPlus aria-hidden="true" />
                        <div>
                            <h2 id="new-student-title">Thêm học sinh mới</h2>
                            <p>Bản xem thử · Hồ sơ sẽ mất khi tải lại trang. Chưa tạo tài khoản.</p>
                        </div>
                        <button type="button" aria-label="Đóng" onClick={() => dialog.current?.close()}>
                            <X />
                        </button>
                    </header>
                    <fieldset>
                        <legend>
                            <span>
                                <UserRound />
                                Thông tin học sinh
                            </span>
                        </legend>
                        <label>
                            Họ và tên <b>*</b>
                            <span>
                                <UserRound />
                                <input
                                    name="name"
                                    required
                                    pattern=".*\S.*"
                                    maxLength={255}
                                    placeholder="Nhập họ và tên học sinh"
                                />
                            </span>
                        </label>
                        <div className={s.pair}>
                            <label>
                                Số điện thoại học sinh <b>*</b>
                                <span>
                                    <Phone />
                                    <input
                                        name="phone"
                                        required
                                        type="tel"
                                        inputMode="numeric"
                                        pattern="[0-9]{10}"
                                        title="Nhập đủ 10 chữ số"
                                        placeholder="Nhập số điện thoại"
                                        onInput={(e) => e.currentTarget.setCustomValidity('')}
                                    />
                                </span>
                            </label>
                            <label>
                                Số điện thoại phụ huynh
                                <span>
                                    <Phone />
                                    <input
                                        name="guardian"
                                        type="tel"
                                        inputMode="numeric"
                                        pattern="[0-9]{10}"
                                        title="Nhập đủ 10 chữ số"
                                        placeholder="Nhập số điện thoại phụ huynh"
                                    />
                                </span>
                            </label>
                        </div>
                    </fieldset>
                    <fieldset>
                        <legend>
                            <span>
                                <GraduationCap />
                                Thông tin học tập
                            </span>
                        </legend>
                        <div className={s.study}>
                            <label>
                                Trường đang học <b>*</b>
                                <span>
                                    <School />
                                    <input
                                        name="school"
                                        required
                                        pattern=".*\S.*"
                                        maxLength={255}
                                        list="student-schools"
                                        placeholder="Tìm kiếm hoặc thêm trường..."
                                    />
                                </span>
                                <datalist id="student-schools">
                                    {schools.map((name) => (
                                        <option key={name} value={name} />
                                    ))}
                                </datalist>
                            </label>
                            <label>
                                Khối <b>*</b>
                                <span>
                                    <Layers />
                                    <select
                                        required
                                        value={grade}
                                        onChange={(e) => {
                                            setGrade(e.target.value)
                                            setClassId('')
                                        }}
                                    >
                                        <option value="">Chọn khối</option>
                                        {classGrades.map((g) => (
                                            <option key={g} value={g}>
                                                Khối {g}
                                            </option>
                                        ))}
                                    </select>
                                </span>
                            </label>
                            <label>
                                Xếp vào lớp
                                <span>
                                    <Users />
                                    <select
                                        disabled={!grade}
                                        value={classId}
                                        onChange={(e) => setClassId(e.target.value)}
                                    >
                                        <option value="">Chọn lớp (không bắt buộc)</option>
                                        {options.map((c) => (
                                            <option key={c.id} value={c.id} disabled={c.count >= c.limit}>
                                                {c.title} ({c.count}/{c.limit}){c.count >= c.limit ? ' · Đã đầy' : ''}
                                            </option>
                                        ))}
                                    </select>
                                </span>
                            </label>
                        </div>
                    </fieldset>
                    <aside>
                        <Info />
                        <p>
                            Nếu chưa xếp lớp, học sinh sẽ được lưu ở trạng thái <strong>Chưa xếp lớp</strong> và có thể
                            xếp lớp sau.
                        </p>
                    </aside>
                </div>
                <footer>
                    <button type="button" onClick={() => dialog.current?.close()}>
                        Hủy
                    </button>
                    <button type="submit">
                        <Plus />
                        Thêm học sinh
                    </button>
                </footer>
            </form>
        </dialog>
    )
}
