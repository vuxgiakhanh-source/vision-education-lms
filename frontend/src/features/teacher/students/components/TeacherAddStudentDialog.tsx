import { useEffect, useRef, useState, type FormEvent } from 'react'
import { isAxiosError } from 'axios'
import { BirthDateInput, birthDateError, readBirthDate } from '../../../../components/BirthDateInput'
import { CalendarDays, GraduationCap, Info, Layers, Phone, Plus, School, UserPlus, UserRound, Users, X } from 'lucide-react'
import { useLiveRevision } from '../../../../lib/useLiveRevision'
import { classGrades } from '../../classes/create/types/classSetup'
import { createStudent, getStudentCreateOptions, type StudentCreateOptions } from '../services/studentCreateService'
import s from './TeacherAddStudentDialog.module.css'

export function TeacherAddStudentDialog({ onClose, onAdded }: { onClose: () => void; onAdded: () => void }) {
    const dialog = useRef<HTMLDialogElement>(null)
    const savingRequest = useRef(false)
    const [grade, setGrade] = useState('')
    const [classId, setClassId] = useState('')
    const [lookups, setLookups] = useState<StudentCreateOptions | 'failed' | null>(null)
    const [lookupRevision, setLookupRevision] = useState(0)
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState('')
    const live = useLiveRevision(true, 'classes', 'directory')
    const options = lookups && lookups !== 'failed' ? lookups : null
    useEffect(() => {
        dialog.current?.showModal()
    }, [])
    useEffect(() => {
        const controller = new AbortController()
        getStudentCreateOptions(controller.signal).then(data => {
            if (controller.signal.aborted) return
            setLookups(data)
            setClassId(id => !id || data.classes.some(c => c.id === Number(id) && c.count < c.capacity) ? id : '')
        }).catch(() => {
            if (!controller.signal.aborted) setLookups('failed')
        })
        return () => controller.abort()
    }, [lookupRevision, live])

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (savingRequest.current || !options || (options.class_required !== false && !classId)) return
        const field = event.currentTarget.querySelector<HTMLInputElement | HTMLSelectElement>('input:invalid, select:invalid')
        if (field) {
            const messages: Record<string, string> = {
                name: 'Nhập họ và tên học sinh.',
                phone: 'Số điện thoại học sinh phải có 10 chữ số, bắt đầu bằng 0.',
                guardian: 'Số điện thoại phụ huynh phải có 10 chữ số, bắt đầu bằng 0.',
                school: 'Nhập tên trường đang học.',
                grade: 'Chọn khối của học sinh.',
            }
            setError(messages[field.name] ?? 'Kiểm tra lại thông tin học sinh.')
            field.focus()
            field.scrollIntoView({ block: 'center' })
            return
        }
        const data = new FormData(event.currentTarget)
        const value = (field: string) => String(data.get(field) ?? '').trim()
        const dateOfBirth = readBirthDate(data)
        if (dateOfBirth === undefined) {
            setError(birthDateError)
            event.currentTarget.querySelector<HTMLInputElement>('[name="date_of_birth"]')?.focus()
            return
        }
        savingRequest.current = true
        setSaving(true)
        setError('')
        try {
            await createStudent({
                name: value('name'),
                phone: value('phone'),
                parent: value('guardian') || null,
                date_of_birth: dateOfBirth,
                school: value('school'),
                grade: Number(grade),
                class_id: classId ? Number(classId) : null,
            })
            onAdded()
            dialog.current?.close()
        } catch (err) {
            if (isAxiosError(err) && [403, 404, 409].includes(err.response?.status ?? 0)) {
                setLookupRevision(value => value + 1)
            }
            const detail = isAxiosError<{ detail?: unknown }>(err) ? err.response?.data?.detail : undefined
            setError(typeof detail === 'string' ? detail : 'Không lưu được học sinh. Vui lòng kiểm tra thông tin và thử lại.')
        } finally {
            savingRequest.current = false
            setSaving(false)
        }
    }

    return (
        <dialog ref={dialog} className={s.dialog} aria-labelledby="new-student-title" onClose={onClose}
            onCancel={event => { if (savingRequest.current) event.preventDefault() }}>
            <form noValidate onSubmit={submit} onChange={() => setError('')} autoComplete="off">
                <div className={s.body}>
                    <header>
                        <UserPlus aria-hidden="true" />
                        <div>
                            <h2 id="new-student-title">Thêm học sinh mới</h2>
                            <p>Học sinh dùng số điện thoại để đăng nhập và phải đổi mật khẩu lần đầu.</p>
                        </div>
                        <button type="button" aria-label="Đóng" disabled={saving} onClick={() => dialog.current?.close()}>
                            <X />
                        </button>
                    </header>
                    <fieldset disabled={saving}>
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
                        <label>
                            Ngày sinh (không bắt buộc)
                            <span>
                                <CalendarDays aria-hidden="true" />
                                <BirthDateInput clearError={error === birthDateError ? () => setError('') : undefined} />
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
                                        pattern="0[0-9]{9}"
                                        title="Nhập 10 chữ số bắt đầu bằng 0"
                                        placeholder="Nhập số điện thoại"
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
                                        pattern="0[0-9]{9}"
                                        title="Nhập 10 chữ số bắt đầu bằng 0"
                                        placeholder="Nhập số điện thoại phụ huynh"
                                    />
                                </span>
                            </label>
                        </div>
                    </fieldset>
                    <fieldset disabled={saving}>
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
                                    {options?.schools.map((name) => (
                                        <option key={name} value={name} />
                                    ))}
                                </datalist>
                            </label>
                            <label>
                                Khối <b>*</b>
                                <span>
                                    <Layers />
                                    <select
                                        name="grade"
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
                                        disabled={!grade || !options}
                                        required={options?.class_required !== false}
                                        value={classId}
                                        onChange={(e) => setClassId(e.target.value)}
                                    >
                                        <option value="">{options?.class_required === false ? 'Chọn lớp (không bắt buộc)' : 'Chọn lớp phụ trách'}</option>
                                        {options?.classes.filter(c => c.grade === Number(grade)).map(c => (
                                            <option key={c.id} value={c.id} disabled={c.count >= c.capacity}>
                                                {c.name} ({c.count}/{c.capacity}){c.count >= c.capacity ? ' · Đã đầy' : ''}
                                            </option>
                                        ))}
                                    </select>
                                </span>
                                {lookups === null && <small role="status">Đang tải danh sách lớp…</small>}
                            </label>
                        </div>
                        {lookups === 'failed' && <p role="status">
                            Không tải được danh sách lớp.{' '}
                            <button type="button" className="underline" onClick={() => {
                                setLookups(null)
                                setLookupRevision(value => value + 1)
                            }}>Thử lại</button>
                        </p>}
                    </fieldset>
                    <aside>
                        <Info />
                        {options?.class_required === false
                            ? <p>Có thể lưu học sinh ở trạng thái <strong>Chưa xếp lớp</strong> và xếp lớp sau.</p>
                            : <p>Chọn một lớp bạn phụ trách còn chỗ trong khối đã chọn.</p>}
                    </aside>
                </div>
                <footer>
                    {error && <p role="alert" className={s.error}>{error}</p>}
                    <button type="button" disabled={saving} onClick={() => dialog.current?.close()}>
                        Hủy
                    </button>
                    <button type="submit" disabled={saving || !options || (options.class_required !== false && !classId)}>
                        <Plus />
                        {saving ? 'Đang lưu…' : 'Thêm học sinh'}
                    </button>
                </footer>
            </form>
        </dialog>
    )
}
