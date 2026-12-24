import { RetryButton } from '../../../../components/RetryButton'
import { useEffect, useRef, useState } from 'react'
import { isAxiosError } from 'axios'
import { useLiveRevision } from '../../../../lib/useLiveRevision'
import { changeEnrollment, enrollmentOptions, type Enrollment, type Action } from '../services/studentEnrollmentService'

const labels = {
    assign: 'Xếp lớp', temporary: 'Đổi tạm một buổi', permanent: 'Chuyển lớp cố định',
    leave: 'Rời lớp', withdraw: 'Cho nghỉ học', resume: 'Cho học lại', correct_grade: 'Sửa khối nhập sai',
}

function time(value: string) {
    return value.slice(0, 10).split('-').reverse().join('/') + ' · ' + value.slice(11, 16)
}

type Form = { data?: Enrollment; action?: Action; target: number; notice?: string }

function refreshForm(form: Form, data: Enrollment): Form {
    const { data: previous, action, target } = form
    if (!previous || !action) return { ...form, data }
    if (!data.actions?.includes(action) || previous.version !== data.version || previous.grade !== data.grade ||
        previous.withdrawn !== data.withdrawn || previous.finished !== data.finished ||
        previous.permanent.current_enrollment_id !== data.permanent.current_enrollment_id) {
        return { data, target: 0, notice: 'Thông tin xếp lớp đã thay đổi. Hãy chọn lại thao tác.' }
    }
    if (action === 'temporary' || action === 'permanent') {
        if (JSON.stringify(previous.temporary?.source) !== JSON.stringify(data.temporary?.source)) {
            return { data, target: 0, notice: 'Buổi học đã thay đổi. Hãy kiểm tra lại lịch trước khi chuyển.' }
        }
    }
    if (action === 'temporary' && target) {
        const option = (value: Enrollment) => value.temporary?.options.find(s => s.session_id === target)
        if (!option(data) || JSON.stringify(option(previous)) !== JSON.stringify(option(data)) ||
            previous.session_classes[target] !== data.session_classes[target]) {
            return { data, target: 0, notice: 'Buổi học đã thay đổi. Hãy kiểm tra lại lịch trước khi đổi buổi.' }
        }
    }
    if (target && (action === 'assign' || action === 'permanent')) {
        const selected = data.permanent.options.find(c => c.class_id === target)
        const prior = previous.permanent.options.find(c => c.class_id === target)
        if (!selected || selected.is_full || selected.class_name !== prior?.class_name ||
            JSON.stringify(selected.first_session) !== JSON.stringify(prior?.first_session)) {
            return { data, action, target: 0, notice: selected?.is_full
                ? 'Lớp vừa đủ sĩ số. Hãy chọn lớp khác.' : 'Lớp hoặc lịch học đã thay đổi. Hãy chọn lại lớp.' }
        }
    }
    return { ...form, data }
}

export function TeacherStudentEnrollment({ studentId, onRefresh }: { studentId: number; onRefresh?: () => void }) {
    const [{ data, action, target, notice }, setForm] = useState<Form>({ target: 0 })
    const [revision, setRevision] = useState(0)
    const live = useLiveRevision(true, 'directory', 'classes', 'schedule', 'reports')
    const setTarget = (value: number) => setForm(form => ({ ...form, target: value, notice: undefined }))
    const [error, setError] = useState('')
    const [success, setSuccess] = useState('')
    const [busy, setBusy] = useState(false)
    const saving = useRef(false)
    useEffect(() => {
        if (busy || error) return
        const controller = new AbortController()
        enrollmentOptions(studentId, controller.signal).then(result => {
            if (!controller.signal.aborted) setForm(form => refreshForm(form, result))
        }).catch(err => {
            if (!controller.signal.aborted) setError(isAxiosError(err) && err.response?.status === 404
                ? 'Học sinh không còn thuộc lớp bạn phụ trách.' : 'Không tải được thông tin lớp.')
        })
        return () => controller.abort()
    }, [studentId, revision, live, busy, error])

    function reload() {
        setForm({ target: 0 })
        setError('')
        setRevision(v => v + 1)
        onRefresh?.()
    }

    async function save() {
        if (!data || !action || !data.actions?.includes(action) || saving.current) return
        saving.current = true
        setBusy(true)
        try {
            await changeEnrollment(studentId, data, action, target)
            setSuccess('Đã cập nhật lịch học và trạng thái.')
            reload()
        } catch (err) {
            const detail = isAxiosError(err) ? err.response?.data?.detail : null
            setError(typeof detail === 'string' && detail ? detail : 'Chưa xác nhận được kết quả. Hãy tải lại để kiểm tra.')
        } finally {
            saving.current = false
            setBusy(false)
        }
    }
    if (error) return <p className="profile-panel-copy" role="alert">{error} <RetryButton onClick={reload}>Tải lại</RetryButton></p>
    if (!data) return <p className="profile-panel-copy">Đang tải thông tin lớp…</p>
    const current = data.permanent.current_class
    const actions = data.actions ?? []
    const first = data.permanent.options.find(c => c.class_id === target)?.first_session
    const source = data.temporary?.source
    const choose = action === 'assign' || action === 'permanent' || action === 'temporary' || action === 'correct_grade'
    return <div className="profile-account student-enrollment">
        <strong>{data.withdrawn ? 'Đã nghỉ học' : current ? 'Đang học · ' + current.class_name : data.finished ? 'Đã học xong' : 'Chưa xếp lớp'}</strong>
        {source && source.current_session_id !== source.original_session_id && action !== 'temporary' &&
            <p>Buổi đã đổi · {source.topic} · {time(source.starts_at)}</p>}
        {success && <p role="status">{success}</p>}
        {notice && <p role="status">{notice}</p>}
        {!action && current && actions.includes('withdraw') && <p>Cần sửa khối? Cho học sinh rời lớp trước.</p>}
        {!action ? <div className="profile-account-actions">
            {actions.map(a => <button key={a} onClick={() => { setForm({ data, action: a, target: 0 }); setSuccess('') }}>{labels[a]}</button>)}
        </div> : <>
            <strong>{labels[action]}</strong>
            {action === 'withdraw' && <p>Nghỉ học từ bây giờ, kết thúc lớp hiện tại và hủy các buổi đổi tạm chưa học. Giữ hồ sơ, quyền đăng nhập, bài thi và học phí.</p>}
            {action === 'resume' && <p>Dùng lại hồ sơ này và chuyển về Chưa xếp lớp. Bạn có thể chọn lớp sau khi xác nhận.</p>}
            {action === 'leave' && <p>Chuyển về Chưa xếp lớp và hủy các buổi đổi tạm chưa học. Học sinh vẫn theo học tại trung tâm.</p>}
            {action === 'correct_grade' && <>
                <p>Dùng khi khối bị nhập sai hoặc chuyển khối nhầm. Lên lớp đầu năm học thì dùng Chuyển khối ở trang Lớp học.</p>
                <label>Khối đúng
                    <select value={target} disabled={busy} onChange={e => setTarget(Number(e.target.value))}>
                        <option value={0}>Đang là Khối {data.grade}</option>
                        {[10, 11, 12].filter(grade => grade !== data.grade).map(grade => <option key={grade} value={grade}>Khối {grade}</option>)}
                    </select>
                </label>
            </>}
            {(action === 'assign' || action === 'permanent') && <>
                <label>Lớp mới
                    <select value={target} disabled={busy} onChange={e => setTarget(Number(e.target.value))}>
                        <option value={0}>Chọn lớp cùng khối</option>
                        {data.permanent.options.map(c => <option key={c.class_id} value={c.class_id} disabled={c.is_full}>
                            {c.class_name}{c.is_full ? ' · Đã đầy' : ''}
                        </option>)}
                    </select>
                </label>
                {!data.permanent.options.length && <p>Không có lớp phù hợp.</p>}
                {action === 'permanent' && target > 0 && <p>{first ? 'Buổi đầu ' + time(first.starts_at) : 'Lớp mới chưa có lịch phù hợp.'} Các buổi đổi tạm chưa học sẽ bị hủy.</p>}
            </>}
            {action === 'temporary' && (source && data.temporary?.options.length ? <>
                <p>{source.topic} · {time(source.starts_at)}</p>
                <label>Buổi thay thế
                    <select disabled={busy} value={target} onChange={e => setTarget(Number(e.target.value))}>
                        <option value={0}>Chọn buổi cùng bài</option>
                        {data.temporary.options.map(s => <option key={s.session_id} value={s.session_id}>
                            {data.session_classes[s.session_id]} · {time(s.starts_at)} – {s.ends_at.slice(11, 16)}
                        </option>)}
                    </select>
                </label>
            </> : <p>Chưa có buổi thay thế phù hợp.</p>)}
            <div className="profile-account-actions">
                <button disabled={busy} onClick={() => setForm({ data, target: 0 })}>Hủy</button>
                <button disabled={busy || (choose && !target)} onClick={save}>{busy ? 'Đang lưu…' : 'Xác nhận'}</button>
            </div>
        </>}
    </div>
}
