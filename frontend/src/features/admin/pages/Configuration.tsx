import { useState, type ReactNode } from 'react'
import { Save, RotateCcw, Bell, Building2, Clock, FolderUp, ShieldCheck, SlidersHorizontal } from 'lucide-react'
import { useInputDialog } from '../../../components/useInputDialog'
import { Load, Title } from '../components/Widgets'
import { adminApi, message, useRead } from '../services/admin'
import type { Settings, Options, Rights } from '../types/admin'

const groups = {
    center: ['Thông tin trung tâm', Building2, ['name', 'teacher', 'contact', 'address']],
    sessions: ['Phiên đăng nhập', Clock, ['student_days', 'staff_hours', 'sessions']],
    roles: ['Quyền quản trị phụ', ShieldCheck, ['teacher_rights', 'assistant_rights']],
    notice: ['Thông báo bảo trì', Bell, ['maintenance', 'notice', 'start', 'end']],
    files: ['Giới hạn tải tệp', FolderUp, ['material_mb', 'exam_mb']],
    alerts: ['Ngưỡng cảnh báo', SlidersHorizontal, ['cpu', 'memory', 'disk', 'latency', 'errors', 'sweeper']],
} as const
type Group = keyof typeof groups
const keys = Object.keys(groups) as Group[]

export function Configuration() {
    const [refresh, reload] = useState(0)
    const { data, error } = useRead<Settings>('/admin/settings', refresh)
    return data ? (
        <Editor key={data.version} initial={data} reload={() => reload((n) => n + 1)} />
    ) : (
        <Load error={error} />
    )
}
function Editor({ initial, reload }: { initial: Settings; reload: () => void }) {
    const [saved, setSaved] = useState(initial)
    const [draft, setDraft] = useState(initial.data)
    const [busy, setBusy] = useState(false)
    const [note, setNote] = useState('')
    const { inputDialog, confirmAction } = useInputDialog()
    function change(key: keyof Options, val: string | number | boolean | Rights | null) {
        setDraft({ ...draft, [key]: val })
        setNote('')
    }
    function field(key: keyof Options, label: string, range?: [number, number], time = false) {
        return (
            <label>
                {label}
                <input
                    value={String(draft[key] ?? '').slice(0, time ? 16 : 300)}
                    type={time ? 'datetime-local' : range ? 'number' : 'text'}
                    min={range?.[0]}
                    max={range?.[1]}
                    onChange={(e) =>
                        change(key, range ? Number(e.target.value) : time ? e.target.value || null : e.target.value)
                    }
                />
            </label>
        )
    }
    function changed(k: Group) {
        return groups[k][2].some((key) => JSON.stringify(draft[key]) !== JSON.stringify(saved.data[key]))
    }
    async function restore() {
        if (
            busy ||
            !(await confirmAction(
                'Thay bản nháp bằng mặc định hệ thống? Cần bấm Lưu thay đổi để áp dụng.',
                'Khôi phục'
            ))
        )
            return
        setBusy(true)
        try {
            const { data } = await adminApi.get<Options>('/admin/settings/defaults')
            setDraft(data)
            setNote('Đã nạp mặc định vào bản nháp.')
        } catch (e) {
            setNote(message(e))
        } finally {
            setBusy(false)
        }
    }
    async function save() {
        if (busy) return
        const data = draft
        if (data.maintenance && (!data.start || !data.end || data.end <= data.start || !data.notice.trim())) {
            setNote('Điền thông báo, giờ bắt đầu và giờ kết thúc hợp lệ.')
            return
        }
        if (
            !(await confirmAction(
                'Áp dụng thay đổi cho ' +
                    keys
                        .filter(changed)
                        .map((k) => groups[k][0])
                        .join(', ') +
                    '?',
                'Lưu thay đổi'
            ))
        )
            return
        setBusy(true)
        try {
            const { data: result } = await adminApi.put<Settings>('/admin/settings', { version: saved.version, data })
            setSaved(result)
            setDraft(result.data)
            setNote('Đã lưu thay đổi.')
        } catch (e) {
            setNote(message(e))
        } finally {
            setBusy(false)
        }
    }
    function group(k: Group, children: ReactNode) {
        const [title, Icon] = groups[k]
        return (
            <section className="box" id={k}>
                <Title icon={Icon} extra={changed(k) && <span className="chip orange">Chưa lưu</span>}>
                    {title}
                </Title>
                <fieldset disabled={busy} className="fields">
                    {children}
                </fieldset>
            </section>
        )
    }
    return (
        <>
            {inputDialog}
            {note && (
                <div className="feedback" role="status">
                    {note}
                    <button
                        onClick={async () => {
                            if (!keys.some(changed) || (await confirmAction('Bỏ các thay đổi chưa lưu?', 'Tải lại')))
                                reload()
                        }}
                    >
                        Tải lại
                    </button>
                </div>
            )}
            <div className="config">
                <nav className="box">
                    {keys.map((k) => {
                        const [label, Icon] = groups[k]
                        return (
                            <a href={'#' + k} key={k}>
                                <Icon size={17} />
                                {label}
                                {changed(k) ? ' •' : ''}
                            </a>
                        )
                    })}
                </nav>
                <div className="settingsGrid">
                    {group(
                        'center',
                        <>
                            {field('name', 'Tên trung tâm')}
                            {field('teacher', 'Giáo viên chính')}
                            {field('contact', 'Thông tin hỗ trợ')}
                            {field('address', 'Địa chỉ')}
                        </>
                    )}
                    {group(
                        'sessions',
                        <>
                            {field('student_days', 'Ghi nhớ học sinh (1–30 ngày)', [1, 30])}
                            {field('staff_hours', 'Ghi nhớ nhân sự (1–24 giờ)', [1, 24])}
                            {field('sessions', 'Phiên ghi nhớ tối đa (0–20)', [0, 20])}
                            <small>
                                0 là không giới hạn. Áp dụng khi cấp phiên mới. Phiên cũ nhất mất quyền làm mới khi vượt
                                giới hạn.
                            </small>
                        </>
                    )}
                    {group(
                        'roles',
                        <>
                            {(['teacher_rights', 'assistant_rights'] as const).map((k) => (
                                <div key={k}>
                                    <h3>{k === 'teacher_rights' ? 'Giáo viên' : 'Trợ giảng'}</h3>
                                    {(['accounts', 'manage', 'journal'] as const).map((right, i) => (
                                        <label className="toggle" key={right}>
                                            <input
                                                type="checkbox"
                                                checked={draft[k][right]}
                                                disabled={right === 'manage' && !draft[k].accounts}
                                                onChange={(e) =>
                                                    change(k, {
                                                        ...draft[k],
                                                        [right]: e.target.checked,
                                                        ...(right === 'accounts' && !e.target.checked
                                                            ? { manage: false }
                                                            : {}),
                                                    })
                                                }
                                            />
                                            {
                                                [
                                                    'Xem tài khoản học sinh',
                                                    'Khóa, đặt lại mật khẩu, thu hồi phiên',
                                                    'Xem nhật ký của mình',
                                                ][i]
                                            }
                                        </label>
                                    ))}
                                </div>
                            ))}
                            <small>Chỉ điều chỉnh quyền ở khu vực quản trị. Trợ giảng không có quyền Tài chính.</small>
                        </>
                    )}
                    {group(
                        'notice',
                        <>
                            <label className="toggle">
                                <input
                                    type="checkbox"
                                    checked={draft.maintenance}
                                    onChange={(e) => change('maintenance', e.target.checked)}
                                />
                                Hiện thông báo trong khoảng giờ
                            </label>
                            <label>
                                Nội dung
                                <textarea
                                    rows={3}
                                    maxLength={300}
                                    value={draft.notice}
                                    onChange={(e) => change('notice', e.target.value)}
                                />
                            </label>
                            {field('start', 'Bắt đầu (giờ Việt Nam)', undefined, true)}
                            {field('end', 'Kết thúc', undefined, true)}
                            <small>Thông báo vẫn cho phép học sinh làm bài.</small>
                        </>
                    )}
                    {group(
                        'files',
                        <>
                            {field('material_mb', 'Tài liệu (1–50 MB)', [1, 50])}
                            {field('exam_mb', 'Tệp đề (1–50 MB)', [1, 50])}
                            <small>Áp dụng cho lượt tải lên mới.</small>
                        </>
                    )}
                    {group(
                        'alerts',
                        <>
                            {field('cpu', 'CPU (%)', [1, 100])}
                            {field('memory', 'RAM (%)', [1, 100])}
                            {field('disk', 'Ổ đĩa (%)', [1, 100])}
                            {field('latency', 'API P95 (ms)', [10, 60000])}
                            {field('errors', 'Lỗi 5xx (%)', [1, 100])}
                            {field('sweeper', 'Sweeper trễ (giây)', [60, 3600])}
                        </>
                    )}
                </div>
                <aside className="box">
                    <Title icon={ShieldCheck}>Thiết lập quan trọng</Title>
                    <p>Thông số đang áp dụng cho trung tâm. Thay đổi sẽ có hiệu lực sau khi lưu.</p>
                    <div className="line">
                        <Building2 />
                        Trung tâm<b>{saved.data.name}</b>
                    </div>
                    <div className="line">
                        <Clock />
                        Học sinh<b>{saved.data.student_days} ngày</b>
                    </div>
                    <div className="line">
                        <Clock />
                        Nhân sự<b>{saved.data.staff_hours} giờ</b>
                    </div>
                    <div className="line">
                        <Bell />
                        Thông báo<b>{saved.data.maintenance ? 'Đã bật' : 'Tắt'}</b>
                    </div>
                    <div className="line">
                        <ShieldCheck />
                        Phiên ghi nhớ<b>{saved.data.sessions || 'Không giới hạn'}</b>
                    </div>
                    <div className="line">
                        <FolderUp />
                        Tài liệu<b>{saved.data.material_mb} MB</b>
                    </div>
                    <div className="line">
                        <FolderUp />
                        Tệp đề<b>{saved.data.exam_mb} MB</b>
                    </div>
                    <small>Phiên bản {saved.version}</small>
                </aside>
            </div>
            <div className="tools configSave">
                <button disabled={busy} onClick={restore}>
                    <RotateCcw size={18} />
                    Khôi phục mặc định
                </button>
                <button className="primary" disabled={busy || !keys.some(changed)} onClick={save}>
                    <Save size={18} />
                    Lưu thay đổi
                </button>
            </div>
        </>
    )
}
