import { useScreenCache } from '../services/workspace'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Save, RotateCcw, Bell, Building2, Clock, FolderUp, ShieldCheck, SlidersHorizontal } from 'lucide-react'
import { useInputDialog } from '../../../components/useInputDialog'
import { Load, Title } from '../components/Widgets'
import { adminApi, message, useRead } from '../services/admin'
import type { Settings, Options, Rights } from '../types/admin'

const groups = {
    center: ['Thông tin trung tâm', Building2, ['name']],
    sessions: ['Phiên đăng nhập', Clock, ['student_days', 'staff_hours', 'sessions']],
    roles: ['Quyền hỗ trợ học sinh', ShieldCheck, ['teacher_rights', 'assistant_rights']],
    notice: ['Thông báo bảo trì', Bell, ['maintenance', 'notice', 'start', 'end']],
    files: ['Giới hạn tải tệp', FolderUp, ['material_mb', 'exam_mb']],
    alerts: ['Ngưỡng cảnh báo', SlidersHorizontal, ['cpu', 'memory', 'disk', 'latency', 'errors', 'sweeper']],
} as const
type Group = keyof typeof groups
const keys = Object.keys(groups) as Group[]

export function Configuration() {
    const [refresh, reload] = useState(0)
    const { data, error, cached } = useRead<Settings>('/admin/settings', refresh)
    return data ? (
        <div className="contents" inert={cached} aria-busy={!!cached}>
            <Editor key={data.version} initial={data} reload={() => reload((n) => n + 1)} />
        </div>
    ) : (
        <>
            <Load error={error} />
            {error && <button className="btn" onClick={() => reload((n) => n + 1)}>Thử lại</button>}
        </>
    )
}
function Editor({ initial, reload }: { initial: Settings; reload: () => void }) {
    const cache = useScreenCache()
    const [saved, setSaved] = useState(cache?.settingsDraft?.base ?? initial)
    const [draft, setDraft] = useState(cache?.settingsDraft?.data ?? initial.data)
    const [invalidKey, setInvalidKey] = useState<string>()
    const dirty = keys.some(changed)
    const conflict = saved.version < initial.version
    useEffect(() => {
        cache?.keepDraft(dirty ? { base: saved, data: draft } : undefined)
    }, [cache, dirty, draft, saved])
    const [busy, setBusy] = useState(false)
    const [note, setNote] = useState('')
    const fields = useRef<HTMLDivElement>(null)
    const { inputDialog, confirmAction } = useInputDialog()
    function change(key: keyof Options, val: string | number | boolean | Rights | null) {
        setInvalidKey(undefined)
        setDraft({ ...draft, [key]: val })
        setNote('')
    }
    function field(key: keyof Options, label: string, range?: [number, number], time = false) {
        return (
            <label>
                {label}
                <input
                    name={key}
                    aria-invalid={invalidKey === key}
                    aria-describedby={invalidKey === key ? 'setting-error' : undefined}
                    value={String(draft[key] ?? '').slice(0, time ? 16 : 300)}
                    type={time ? 'datetime-local' : range ? 'number' : 'text'}
                    maxLength={key === 'name' ? 80 : undefined}
                    required={!!range || key === 'name'}
                    pattern={key === 'name' ? '.*\\S.*' : undefined}
                    disabled={time && !draft.maintenance}
                    min={range?.[0]}
                    max={range?.[1]}
                    onChange={(e) => {
                        const value = e.target.value
                        change(key, range && value !== '' ? Number(value) : time ? value || null : value)
                    }}
                />
                {invalidKey === key && (
                    <span role="alert" id="setting-error">
                        {range ? `Nhập số nguyên từ ${range[0]} đến ${range[1]}.` : time ? 'Kiểm tra lại thời gian.' : 'Nhập tên trung tâm.'}
                    </span>
                )}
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
                'Khôi phục mặc định và giữ nguyên phân quyền hiện tại? Cần bấm Lưu thay đổi để áp dụng.',
                'Khôi phục'
            ))
        )
            return
        setBusy(true)
        try {
            const { data } = await adminApi.get<Options>('/admin/settings/defaults')
            const { teacher, address, contact, teacher_rights, assistant_rights } = draft
            setInvalidKey(undefined)
            setDraft({ ...data, teacher, address, contact, teacher_rights, assistant_rights })
            setNote('Đã nạp mặc định vào bản nháp.')
        } catch (e) {
            setNote(message(e))
        } finally {
            setBusy(false)
        }
    }
    async function save() {
        if (busy) return
        const invalid = fields.current?.querySelector<HTMLInputElement>('input:invalid')
        if (invalid) {
            invalid.focus()
            setInvalidKey(invalid.name)
            return
        }
        const data = { ...draft, name: draft.name.trim() }
        if ((data.start && data.end && data.end <= data.start) ||
            (data.maintenance && (!data.start || !data.end || !data.notice.trim()))) {
            fields.current?.querySelector<HTMLElement>(!data.notice.trim() ? 'textarea' : !data.start ? '[name=start]' : '[name=end]')?.focus()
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
            cache?.remember('/admin/settings', { url: '/admin/settings', data: result, time: new Date() })
            cache?.keepDraft()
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
            {(dirty || note || conflict) && (
                <div className="feedback" role="status">
                    {note || (conflict
                        ? 'Cấu hình đã thay đổi ở phiên khác. Bản nháp cũ chưa được áp dụng.'
                        : 'Chưa lưu. Bản nháp được giữ khi chuyển mục trong Admin.')}
                    <button disabled={busy} onClick={async () => {
                        if (dirty && !(await confirmAction('Bỏ bản nháp và tải cấu hình đang áp dụng?', 'Bỏ bản nháp'))) return
                        cache?.keepDraft()
                        setInvalidKey(undefined)
                        if (conflict) setSaved(initial)
                        setDraft(conflict ? initial.data : saved.data)
                        setNote('')
                        reload()
                    }}>{dirty ? 'Bỏ bản nháp' : 'Tải lại'}</button>
                </div>
            )}
            <div className="config" inert={busy} ref={fields}>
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
                            <small>Tên hiển thị trên thanh điều hướng quản trị. Tối đa 80 ký tự.</small>
                        </>
                    )}
                    {group(
                        'sessions',
                        <>
                            {field('student_days', 'Ghi nhớ học sinh (1–30 ngày)', [1, 30])}
                            {field('staff_hours', 'Ghi nhớ nhân sự (1–24 giờ)', [1, 24])}
                            {field('sessions', 'Phiên ghi nhớ tối đa (0–20)', [0, 20])}
                            <small>
                                0 là không giới hạn. Chỉ áp dụng khi cấp phiên ghi nhớ mới. Khi vượt giới hạn, phiên cũ
                                nhất sẽ không được gia hạn. Người dùng có thể vẫn hoạt động đến khi hết hạn truy cập.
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
                                                    'Đổi số đăng nhập, khóa, mở khóa và đặt lại mật khẩu',
                                                    'Xem nhật ký của mình',
                                                ][i]
                                            }
                                        </label>
                                    ))}
                                </div>
                            ))}
                            <small>Áp dụng cho từng vai trò trong mục Học sinh và Nhật ký của tôi. Chỉ quản trị viên được vào Quản trị.</small>
                        </>
                    )}
                    {group(
                        'notice',
                        <>
                            <label className="toggle">
                                <input
                                    type="checkbox"
                                    checked={draft.maintenance}
                                    onChange={(e) => {
                                        const enabled = e.target.checked
                                        if (!enabled && draft.start && draft.end && draft.end <= draft.start) {
                                            setDraft({ ...draft, maintenance: false, start: saved.data.start, end: saved.data.end })
                                            setNote('Khoảng giờ không hợp lệ. Đã giữ lại thời gian lưu trước đó.')
                                        } else change('maintenance', enabled)
                                    }}
                                />
                                Hiện thông báo trong khoảng giờ
                            </label>
                            <label>
                                Nội dung
                                <textarea
                                    disabled={!draft.maintenance}
                                    rows={3}
                                    maxLength={300}
                                    value={draft.notice}
                                    onChange={(e) => change('notice', e.target.value)}
                                />
                            </label>
                            {field('start', 'Bắt đầu (giờ Việt Nam)', undefined, true)}
                            {field('end', 'Kết thúc', undefined, true)}
                            <small>Chỉ hiển thị thông báo trong thời gian đã chọn. Học sinh vẫn có thể đăng nhập và làm bài.</small>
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
                            <small>Cảnh báo hiển thị trong Admin. Tăng ngưỡng sẽ giảm độ nhạy của cảnh báo.</small>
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
                        Lịch thông báo<b>{saved.data.maintenance ? 'Đã bật' : 'Tắt'}</b>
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
                <button className="primary" disabled={busy || conflict || !dirty} onClick={save}>
                    <Save size={18} />
                    Lưu thay đổi
                </button>
            </div>
        </>
    )
}
