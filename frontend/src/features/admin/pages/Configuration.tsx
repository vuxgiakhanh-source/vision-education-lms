import { DateTimeInput } from '../../../components/DateInput'
import { useScreenCache } from '../services/workspace'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Save, RotateCcw, Bell, Building2, Clock, FolderUp, ShieldCheck, SlidersHorizontal } from 'lucide-react'
import { useInputDialog } from '../../../components/useInputDialog'
import { box, button, chip, feedback, lineRow, Load, primary, secondary, Title } from '../components/Widgets'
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
const label = 'font-[500]! tracking-[-0.02em]'
// Bố cục nhãn và ô nhập theo từng nhóm cấu hình.
const labels: Record<Group, string> = {
    center: label,
    sessions: label + ' grid-cols-[minmax(0,1fr)_29%] items-center',
    roles: label,
    notice: label,
    files: label + ' grid-cols-[minmax(0,1fr)_29%] items-center',
    alerts: label + ' grid-cols-[1fr_42%] items-center',
}
const timeLabel =
    label + ' items-center min-[721px]:grid-cols-[auto_minmax(0,60%)] max-[720.98px]:grid-cols-[minmax(0,1fr)]'
const fieldsets: Record<Group, string> = {
    center: 'grid-cols-[minmax(0,1fr)]',
    sessions: '',
    roles: 'min-[1451px]:grid-cols-[1fr_1fr] max-[1450.98px]:grid-cols-[1fr]',
    notice: '',
    files: '',
    alerts: 'min-[721px]:grid-cols-[repeat(2,minmax(0,1fr))] max-[720.98px]:grid-cols-[minmax(0,1fr)]',
}
const control =
    '[background-color:transparent]! [background-image:linear-gradient(#f5f7fd,#fff)]! rounded-[7px]! min-h-[31px]! [padding:5px_9px]! aria-invalid:[border-color:#c42539]!'
const toggleLabel = 'flex! items-center gap-[9px]! [margin:6px_0] font-[500]! tracking-[-0.02em]'
const toggle =
    "flex! cursor-pointer appearance-none! items-center rounded-[22px]! [border:none]! bg-[#bfcbdb]! h-[19px]! min-h-[19px]! w-[35px]! p-[2px]! max-[720.98px]:text-[14px]! checked:[background:linear-gradient(90deg,#0757ff,#1894ff)]! disabled:cursor-default disabled:opacity-[0.55] before:block before:h-[15px] before:w-[15px] before:rounded-[50%] before:bg-white before:[box-shadow:0_1px_4px_#1e366b40] before:content-[''] checked:before:ml-auto"
const hint = 'col-span-full leading-[1.2]'
const asideLine = lineRow + ' [padding:9px_0]'
const asideIcon = 'w-[17px] text-[color:var(--blue)]'
const asideValue =
    'max-w-[65%] rounded-[22px] [background:#e6efff] [padding:2px_10px] text-right text-[12px] font-[600] text-[#074bba] wrap-anywhere'
const saveButton = button + ' min-[721px]:min-w-[160px] max-[720.98px]:min-w-0 max-[720.98px]:flex-auto max-[720.98px]:p-[8px]'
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
            {error && <button className={button + ' ' + secondary} onClick={() => reload((n) => n + 1)}>Thử lại</button>}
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
    function field(group: Group, key: keyof Options, text: string, range?: [number, number], time = false) {
        return (
            <label className={time ? timeLabel : labels[group]}>
                {text}
                {time ? (
                    <DateTimeInput
                        fieldName={key}
                        label={text}
                        invalid={invalidKey === key}
                        describedBy={invalidKey === key ? 'setting-error' : undefined}
                        value={String(draft[key] ?? '').slice(0, 16)}
                        disabled={!draft.maintenance}
                        onChange={(moment) => change(key, moment || null)}
                    />
                ) : (
                    <input
                        className={control + ' max-[720.98px]:text-[14px]!'}
                        name={key}
                        aria-invalid={invalidKey === key}
                        aria-describedby={invalidKey === key ? 'setting-error' : undefined}
                        value={String(draft[key] ?? '').slice(0, 300)}
                        type={range ? 'number' : 'text'}
                        maxLength={key === 'name' ? 80 : undefined}
                        required={!!range || key === 'name'}
                        pattern={key === 'name' ? '.*\\S.*' : undefined}
                        min={range?.[0]}
                        max={range?.[1]}
                        onChange={(e) => {
                            const value = e.target.value
                            change(key, range && value !== '' ? Number(value) : value)
                        }}
                    />
                )}
                {invalidKey === key && (
                    <span role="alert" id="setting-error" className="col-span-full text-[13px] font-[600] text-[#b91c35]">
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
            <section
                className={box + ' scroll-mt-[60px] [padding:10px_15px] target:[border-color:#438dfa]'}
                id={k}
            >
                <Title
                    icon={Icon}
                    variant="config"
                    extra={changed(k) && <span className={chip('orange')}>Chưa lưu</span>}
                >
                    {title}
                </Title>
                <fieldset disabled={busy} className={'mt-[8px] grid gap-[5px] ' + fieldsets[k]}>
                    {children}
                </fieldset>
            </section>
        )
    }
    return (
        <>
            {inputDialog}
            {(dirty || note || conflict) && (
                <div className={feedback} role="status">
                    {note || (conflict
                        ? 'Cấu hình đã thay đổi ở phiên khác. Bản nháp cũ chưa được áp dụng.'
                        : 'Chưa lưu. Bản nháp được giữ khi chuyển mục trong Admin.')}
                    <button className={button + ' ' + secondary} disabled={busy} onClick={async () => {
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
            <div
                className="grid [align-items:start] gap-[10px] min-[1451px]:grid-cols-[200px_minmax(0,1fr)_minmax(230px,22%)] min-[1261px]:max-[1450.98px]:grid-cols-[1fr_260px] max-[1260.98px]:grid-cols-[minmax(0,1fr)]"
                data-config
                inert={busy}
                ref={fields}
            >
                <nav
                    className={
                        box +
                        ' [align-self:stretch] p-[8px] max-[1450.98px]:col-span-full max-[1450.98px]:flex max-[1450.98px]:flex-wrap'
                    }
                >
                    {keys.map((k) => {
                        const [label, Icon] = groups[k]
                        return (
                            <a
                                className="[margin:4px_0] flex items-center rounded-[12px] font-[500] text-[color:var(--ink)] hover:[background:#ebf3ff] hover:text-[color:var(--blue)]! hover:underline focus:[background:#ebf3ff] focus:text-[color:var(--blue)]! min-[721px]:gap-[12px] min-[721px]:[padding:11px_7px] min-[721px]:text-[14px] max-[720.98px]:gap-[4px] max-[720.98px]:p-[5px] max-[720.98px]:text-[12px] max-[720.98px]:whitespace-nowrap [[data-config]:not(:has(:target))_&:first-child]:[background:#ebf3ff] [[data-config]:not(:has(:target))_&:first-child]:text-[#0053c7]"
                                href={'#' + k}
                                key={k}
                            >
                                <Icon size={17} />
                                {label}
                                {changed(k) ? ' •' : ''}
                            </a>
                        )
                    })}
                </nav>
                <div className="grid items-stretch gap-[10px] min-[721px]:grid-cols-[repeat(2,minmax(0,1fr))] max-[720.98px]:grid-cols-[minmax(0,1fr)]">
                    {group(
                        'center',
                        <>
                            {field('center', 'name', 'Tên trung tâm')}
                            <small className={hint}>Tên hiển thị trên thanh điều hướng quản trị. Tối đa 80 ký tự.</small>
                        </>
                    )}
                    {group(
                        'sessions',
                        <>
                            {field('sessions', 'student_days', 'Ghi nhớ học sinh (1–30 ngày)', [1, 30])}
                            {field('sessions', 'staff_hours', 'Ghi nhớ nhân sự (1–24 giờ)', [1, 24])}
                            {field('sessions', 'sessions', 'Phiên ghi nhớ tối đa (0–20)', [0, 20])}
                            <small className={hint}>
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
                                    <h3 className="mt-[2px]! mb-[2px]! text-[#174582]">{k === 'teacher_rights' ? 'Giáo viên' : 'Trợ giảng'}</h3>
                                    {(['accounts', 'manage'] as const).map((right, i) => (
                                        <label className={toggleLabel} key={right}>
                                            <input
                                                className={toggle}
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
                                                ][i]
                                            }
                                        </label>
                                    ))}
                                </div>
                            ))}
                            <small className={hint}>Chỉ quản trị viên được vào Quản trị và xem nhật ký hoạt động.</small>
                        </>
                    )}
                    {group(
                        'notice',
                        <>
                            <label className={toggleLabel}>
                                <input
                                    className={toggle}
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
                            <label className={label}>
                                Nội dung
                                <textarea
                                    className={control + ' h-[60px]'}
                                    disabled={!draft.maintenance}
                                    rows={3}
                                    maxLength={300}
                                    value={draft.notice}
                                    onChange={(e) => change('notice', e.target.value)}
                                />
                            </label>
                            {field('notice', 'start', 'Bắt đầu (giờ Việt Nam)', undefined, true)}
                            {field('notice', 'end', 'Kết thúc', undefined, true)}
                            <small className={hint}>Chỉ hiển thị thông báo trong thời gian đã chọn. Học sinh vẫn có thể đăng nhập và làm bài.</small>
                        </>
                    )}
                    {group(
                        'files',
                        <>
                            {field('files', 'material_mb', 'Tài liệu (1–50 MB)', [1, 50])}
                            {field('files', 'exam_mb', 'Tệp đề (1–50 MB)', [1, 50])}
                            <small className={hint}>Áp dụng cho lượt tải lên mới.</small>
                        </>
                    )}
                    {group(
                        'alerts',
                        <>
                            {field('alerts', 'cpu', 'CPU (%)', [1, 100])}
                            {field('alerts', 'memory', 'RAM (%)', [1, 100])}
                            {field('alerts', 'disk', 'Ổ đĩa (%)', [1, 100])}
                            {field('alerts', 'latency', 'API P95 (ms)', [10, 60000])}
                            {field('alerts', 'errors', 'Lỗi 5xx (%)', [1, 100])}
                            {field('alerts', 'sweeper', 'Sweeper trễ (giây)', [60, 3600])}
                            <small className={hint}>Cảnh báo hiển thị trong Admin. Tăng ngưỡng sẽ giảm độ nhạy của cảnh báo.</small>
                        </>
                    )}
                </div>
                <aside className={box + ' [padding:10px_15px]'}>
                    <Title icon={ShieldCheck} variant="config">
                        Thiết lập quan trọng
                    </Title>
                    <p className="mb-[6px] pb-[13px] [border-bottom:1px_solid_var(--line)] text-[color:var(--muted)]">Thông số đang áp dụng cho trung tâm. Thay đổi sẽ có hiệu lực sau khi lưu.</p>
                    <div className={asideLine}>
                        <Building2 className={asideIcon} />
                        Trung tâm<b className={asideValue}>{saved.data.name}</b>
                    </div>
                    <div className={asideLine}>
                        <Clock className={asideIcon} />
                        Học sinh<b className={asideValue}>{saved.data.student_days} ngày</b>
                    </div>
                    <div className={asideLine}>
                        <Clock className={asideIcon} />
                        Nhân sự<b className={asideValue}>{saved.data.staff_hours} giờ</b>
                    </div>
                    <div className={asideLine}>
                        <Bell className={asideIcon} />
                        Lịch thông báo<b className={asideValue}>{saved.data.maintenance ? 'Đã bật' : 'Tắt'}</b>
                    </div>
                    <div className={asideLine}>
                        <ShieldCheck className={asideIcon} />
                        Phiên ghi nhớ<b className={asideValue}>{saved.data.sessions || 'Không giới hạn'}</b>
                    </div>
                    <div className={asideLine}>
                        <FolderUp className={asideIcon} />
                        Tài liệu<b className={asideValue}>{saved.data.material_mb} MB</b>
                    </div>
                    <div className={asideLine}>
                        <FolderUp className={asideIcon} />
                        Tệp đề<b className={asideValue}>{saved.data.exam_mb} MB</b>
                    </div>
                    <small>Phiên bản {saved.version}</small>
                </aside>
            </div>
            <div className="flex flex-wrap items-end justify-end gap-[9px]">
                <button className={saveButton + ' ' + secondary} disabled={busy} onClick={restore}>
                    <RotateCcw size={18} />
                    Khôi phục mặc định
                </button>
                <button className={saveButton + ' ' + primary} disabled={busy || conflict || !dirty} onClick={save}>
                    <Save size={18} />
                    Lưu thay đổi
                </button>
            </div>
        </>
    )
}
