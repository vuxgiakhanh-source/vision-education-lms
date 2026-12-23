import { BirthDateInput, birthDateError, readBirthDate } from '../../../components/BirthDateInput'
import { useLiveRevision } from '../../../lib/useLiveRevision'
import { useMemo, useRef, useState, type FormEvent } from 'react'
import { useSearchParams } from 'next/navigation'
import Link from 'next/link'
import {
    CalendarDays,
    Clock,
    Copy,
    Check,
    Monitor,
    GraduationCap,
    KeyRound,
    Lock,
    LogOut,
    Pencil,
    Plus,
    Shield,
    UserRound,
    Users,
    X,
} from 'lucide-react'
import { useInputDialog } from '../../../components/useInputDialog'
import { adminApi, message, useRead } from '../services/admin'
import { names, type Account, type Access } from '../types/admin'
import { date, Load, Modal, Pages, Stat, Title } from '../components/Widgets'

function domesticPhone(value: string) {
    const compact = value.replace(/[\s.-]/g, '').replace(/^(?:\(\+84\)|\+84)(?:\(0\))?/, '0')
    return /^0[0-9]{9}$/.test(compact) ? compact : value.trim()
}

const normalize = (s: string) =>
    s
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replaceAll('đ', 'd')
type Result = { id: number; temporary_password?: string }
function TemporaryPassword({ password }: { password: string }) {
    const [state, setState] = useState<'ready' | 'copied' | 'manual'>('ready')
    const code = useRef<HTMLElement>(null)

    async function copy() {
        try {
            await navigator.clipboard.writeText(password)
            setState('copied')
        } catch {
            if (!code.current) return
            window.getSelection()?.selectAllChildren(code.current)
            setState('manual')
        }
    }

    return (
        <>
            <div className="secret">
                <code ref={code}>{password}</code>
                <button type="button" onClick={copy} aria-label="Sao chép mật khẩu tạm">
                    {state === 'copied' ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
                    {state === 'copied' ? 'Đã chép' : 'Sao chép'}
                </button>
            </div>
            <span role="status" className={state === 'manual' ? undefined : 'sr-only'}>
                {state === 'manual' && 'Trình duyệt không cho chép tự động. Hãy chọn mật khẩu và nhấn Sao chép hoặc Ctrl+C.'}
                {state === 'copied' && 'Đã sao chép mật khẩu tạm.'}
            </span>
        </>
    )
}

export function Accounts({ access, refresh }: { access: Access; refresh: number }) {
    const initial = useSearchParams().get('q') || ''
    return <Directory key={initial} initial={initial} access={access} refresh={refresh} />
}
function Directory({ initial, access, refresh }: { initial: string; access: Access; refresh: number }) {
    const live = useLiveRevision(true, 'directory', 'admin_sessions', 'admin_operations', 'admin_access')
    const [revision, update] = useState(0)
    const { data: rows, error, time } = useRead<Account[]>('/admin/accounts', refresh + revision + live, true)
    const [query, search] = useState(initial)
    const [role, setRole] = useState('')
    const [active, status] = useState('')
    const [group, filter] = useState('')
    const [page, go] = useState(1)
    const [size, resize] = useState(8)
    const [selected, select] = useState<number>()
    const [edit, show] = useState<Account | 'new'>()
    const [result, done] = useState<Result>()
    const [warning, warn] = useState('')
    const [busy, wait] = useState(false)
    const saving = useRef(false)
    const { confirmAction, inputDialog } = useInputDialog()
    const directory = useMemo(() => {
        const terms = new Map<number, string>()
        const counts = new Map<string, number>()
        const trends = new Map<string, number[]>()
        const classes = new Set<string>()
        const today = Math.floor(((time?.getTime() ?? 0) + 7 * 3600000) / 86400000)
        let locked = 0
        let online = 0
        for (const u of rows ?? []) {
            terms.set(u.id, normalize([u.name, u.phone, u.classroom, '#' + u.id].join(' ')))
            counts.set(u.role, (counts.get(u.role) ?? 0) + 1)
            if (u.classroom) classes.add(u.classroom)
            if (!u.active) locked++
            if (u.online) online++
            if (!u.created) continue
            const age = today - Math.floor((Date.parse(u.created) + 7 * 3600000) / 86400000)
            if (!(age >= 0)) continue
            for (const key of ['', u.role]) {
                const days = trends.get(key) ?? Array<number>(8).fill(0)
                days[Math.max(0, 7 - age)]++
                trends.set(key, days)
            }
        }
        for (const days of trends.values()) {
            for (let i = 1; i < days.length; i++) days[i] += days[i - 1]
        }
        return { terms, counts, trends, classes: Array.from(classes), locked, online }
    }, [rows, time])
    if (!rows) return <Load error={error} />
    const createdTrend = (role = '') => directory.trends.get(role) ?? Array<number>(8).fill(0)
    const term = normalize(query.trim())
    const byId = /^#\d+$/.test(term)
    const found = rows.filter(
        (u) =>
            (!role || role === u.role) &&
            (!active || (active === 'yes' ? u.active : !u.active)) &&
            (!group || u.classroom === group) &&
            (byId ? '#' + u.id === term : directory.terms.get(u.id)?.includes(term))
    )
    const current = Math.min(page, Math.max(1, Math.ceil(found.length / size)))
    const shown = found.slice((current - 1) * size, current * size)
    const chosen = shown.find((x) => x.id === selected) ?? shown[0]
    const count = (type: string) => directory.counts.get(type) ?? 0
    const locked = directory.locked
    const currentTab = active === 'no' && !role ? 'locked' : role
    function selectTab(key: string) {
        setRole(key === 'locked' ? '' : key)
        status(key === 'locked' ? 'no' : '')
        select(undefined)
        go(1)
    }
    function card(key: string) {
        return {
            pressed: currentTab === key && !query && !group && active === (key === 'locked' ? 'no' : ''),
            select: () => {
                search('')
                filter('')
                selectTab(key)
            },
        }
    }
    async function save(url: string, body: object) {
        if (saving.current) return
        saving.current = true
        wait(true)
        warn('')
        try {
            const { data } = await adminApi.post<Result>(url, body)
            show(undefined)
            update((n) => n + 1)
            select(data.id)
            if (data.temporary_password) done(data)
            else warn('Đã cập nhật tài khoản.')
        } catch (e) {
            warn(message(e))
        } finally {
            saving.current = false
            wait(false)
        }
    }
    async function change(u: Account, action: string, label: string, id?: number) {
        const note =
            action === 'session'
                ? 'Phiên này sẽ không thể làm mới. Phiên truy cập hiện tại còn hiệu lực đến khi hết hạn.'
                : action === 'unlock'
                  ? 'Người dùng có thể đăng nhập lại.'
                  : 'Các phiên đăng nhập cũ sẽ mất hiệu lực.' +
                    (action === 'reset' && u.role === 'student' ? ' Mật khẩu sẽ được đặt về 1.' : '') +
                    (action === 'reset' ? ' Người dùng phải đổi mật khẩu tạm khi đăng nhập lại.' : '') +
                    (u.role === 'student' ? ' Hãy kiểm tra xem học sinh có đang thi không.' : '')
        if (await confirmAction(label + ' cho ' + u.name + ' (#' + u.id + ')? ' + note, label, true))
            await save('/admin/accounts/' + u.id, { action, version: u.version, session_id: id })
    }
    // Count current profiles created by the end of each Vietnam calendar day.

    function submit(e: FormEvent<HTMLFormElement>) {
        e.preventDefault()
        if (!edit) return
        const fields = new FormData(e.currentTarget)
        const creatingStudent = edit === 'new' && fields.get('role') === 'student'
        const dateOfBirth = creatingStudent ? readBirthDate(fields) : null
        if (dateOfBirth === undefined) {
            warn(birthDateError)
            e.currentTarget.querySelector<HTMLInputElement>('[name="date_of_birth"]')?.focus()
            return
        }
        const person = {
            ...(creatingStudent && { date_of_birth: dateOfBirth }),
            name: String(fields.get('name')).trim(),
            phone: domesticPhone(String(fields.get('phone'))),
            role: fields.get('role'),
            grade: Number(fields.get('grade')) || null,
        }
        if (!person.name || !/^0[0-9]{9}$/.test(person.phone))
            return warn('Nhập họ tên và số điện thoại 10 chữ số bắt đầu bằng 0.')
        if (edit === 'new') void save('/admin/accounts', person)
        else void save('/admin/accounts/' + edit.id, { action: 'edit', version: edit.version, person })
    }
    return (
        <>
            {inputDialog}
            {error && (
                <p className="feedback" role="status">
                    Chưa cập nhật được danh sách. Đang hiển thị dữ liệu lần trước.
                </p>
            )}
            <div className={'stats ' + (access.root ? 'five' : 'pair')}>
                <Stat
                    action={card('')}
                    icon={Users}
                    title={access.root ? 'Tổng tài khoản' : 'Học sinh'}
                    value={rows.length}
                    trend={createdTrend()}
                    note={directory.online + ' đang online'}
                />
                {access.root && (
                    <>
                        <Stat
                            action={card('teacher')}
                            icon={GraduationCap}
                            title="Giáo viên"
                            value={count('teacher')}
                            trend={createdTrend('teacher')}
                            color="purple"
                            note="Giáo viên chính"
                        />
                        <Stat
                            action={card('teaching_assistant')}
                            icon={Shield}
                            title="Trợ giảng"
                            value={count('teaching_assistant')}
                            trend={createdTrend('teaching_assistant')}
                            note="Hỗ trợ giảng dạy"
                        />
                        <Stat
                            action={card('student')}
                            icon={GraduationCap}
                            title="Học sinh"
                            value={count('student')}
                            trend={createdTrend('student')}
                            note="Tất cả hồ sơ"
                            color="green"
                        />
                    </>
                )}
                <Stat
                    action={card('locked')}
                    icon={Lock}
                    title="Bị khóa"
                    value={locked}
                    color="red"
                    note="Chặn đăng nhập"
                />
            </div>
            {warning && !edit && (
                <p className="feedback" role="status">
                    {warning}
                </p>
            )}
            <div className="split">
                <section className="box">
                    <div className="tabs">
                        {Object.entries(
                            access.root
                                ? {
                                      '': 'Tất cả',
                                      teacher: names.teacher,
                                      teaching_assistant: names.teaching_assistant,
                                      student: names.student,
                                      locked: 'Bị khóa',
                                  }
                                : { '': 'Học sinh', locked: 'Bị khóa' }
                        ).map(([v, n]) => (
                            <button key={v} aria-pressed={v === currentTab} onClick={() => selectTab(v)}>
                                {v === 'student' ? (
                                    <GraduationCap size={17} />
                                ) : v === 'locked' ? (
                                    <Lock size={17} />
                                ) : (
                                    <Users size={17} />
                                )}
                                {n} ({v === 'locked' ? locked : v ? count(v) : rows.length})
                            </button>
                        ))}
                    </div>
                    <div className="tools">
                        <input
                            type="search"
                            value={query}
                            placeholder="Họ tên, mã, số điện thoại…"
                            aria-label="Lọc tài khoản"
                            onChange={(e) => {
                                search(e.target.value)
                                go(1)
                            }}
                        />
                        {access.root && (
                            <select
                                value={role}
                                aria-label="Vai trò"
                                onChange={(e) => {
                                    setRole(e.target.value)
                                    go(1)
                                }}
                            >
                                <option value="">Mọi vai trò</option>
                                {Object.entries(names).map(([k, v]) => (
                                    <option key={k} value={k}>
                                        {v}
                                    </option>
                                ))}
                            </select>
                        )}
                        <select
                            value={active}
                            aria-label="Trạng thái"
                            onChange={(e) => {
                                status(e.target.value)
                                go(1)
                            }}
                        >
                            <option value="">Mọi trạng thái</option>
                            <option value="yes">Đang mở</option>
                            <option value="no">Bị khóa</option>
                        </select>
                        <select
                            value={group}
                            aria-label="Lớp học"
                            onChange={(e) => {
                                filter(e.target.value)
                                go(1)
                            }}
                        >
                            <option value="">Tất cả lớp</option>
                            {directory.classes
                                .map((c) => (
                                    <option key={c}>{c}</option>
                                ))}
                        </select>
                        {access.root && (
                            <button
                                className="primary"
                                onClick={() => {
                                    warn('')
                                    show('new')
                                }}
                            >
                                <Plus size={17} />
                                Tạo tài khoản
                            </button>
                        )}
                    </div>
                    <div className="scroll">
                        <table>
                            <thead>
                                <tr>
                                    <th>Tài khoản</th>
                                    <th>Vai trò</th>
                                    <th>Trạng thái</th>
                                    <th>Đăng nhập gần nhất</th>
                                    <th>Lớp</th>
                                    {access.manage && <th>Phiên ghi nhớ</th>}
                                    <th>Hành động</th>
                                </tr>
                            </thead>
                            <tbody>
                                {shown.map((u) => (
                                    <tr key={u.id} aria-selected={u === chosen} onClick={() => select(u.id)}>
                                        <td>
                                            <button className="person" onClick={() => select(u.id)}>
                                                <span
                                                    className={
                                                        'avatar ' +
                                                        (u.role === 'teacher'
                                                            ? 'blue'
                                                            : u.role === 'teaching_assistant'
                                                              ? 'purple'
                                                              : u.role === 'student'
                                                                ? 'orange'
                                                                : 'green')
                                                    }
                                                >
                                                    {u.name
                                                        .trim()
                                                        .split(/\s+/)
                                                        .slice(-2)
                                                        .map((s) => s[0])
                                                        .join('')}
                                                </span>
                                                <span>
                                                    {u.name}
                                                    <small>
                                                        #{u.id} · {u.phone}
                                                    </small>
                                                </span>
                                            </button>
                                        </td>
                                        <td>
                                            <span
                                                className={
                                                    'chip ' +
                                                    (u.role === 'student'
                                                        ? 'orange'
                                                        : u.role === 'teaching_assistant'
                                                          ? 'purple'
                                                          : '')
                                                }
                                            >
                                                {names[u.role]}
                                            </span>
                                        </td>
                                        <td>
                                            <span className={'chip ' + (u.active ? 'green' : 'red')}>
                                                {u.active ? 'Đang mở' : 'Bị khóa'}
                                            </span>
                                        </td>
                                        <td>{date(u.last)}</td>
                                        <td>{u.classroom || '—'}</td>
                                        {access.manage && <td>{u.sessions.length} phiên</td>}
                                        <td>
                                            {access.manage && u.role !== 'admin' && (
                                                <>
                                                    {access.root && (
                                                        <button
                                                            title="Sửa tài khoản"
                                                            aria-label={'Sửa ' + u.name}
                                                            onClick={() => {
                                                                warn('')
                                                                show(u)
                                                            }}
                                                        >
                                                            <Pencil size={15} />
                                                        </button>
                                                    )}
                                                    <button
                                                        aria-label={(u.active ? 'Khóa ' : 'Mở khóa ') + u.name}
                                                        onClick={() =>
                                                            change(
                                                                u,
                                                                u.active ? 'lock' : 'unlock',
                                                                u.active ? 'Khóa' : 'Mở khóa'
                                                            )
                                                        }
                                                    >
                                                        <Lock size={15} />
                                                    </button>
                                                </>
                                            )}
                                            <button onClick={() => select(u.id)} aria-label={'Chi tiết ' + u.name}>
                                                •••
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    {!found.length && <p className="empty">Không tìm thấy tài khoản</p>}
                    <Pages
                        page={current}
                        change={go}
                        total={found.length}
                        size={size}
                        resize={(n) => {
                            resize(n)
                            go(1)
                        }}
                    />
                </section>
                {chosen && (
                    <section className={'box details ' + (selected === chosen.id ? 'opened' : '')}>
                        <Title
                            icon={UserRound}
                            extra={
                                <button
                                    className="closeDetail"
                                    aria-label="Đóng chi tiết"
                                    onClick={() => select(undefined)}
                                >
                                    <X size={18} />
                                </button>
                            }
                        >
                            Thông tin tài khoản
                        </Title>
                        <div className="identity">
                            <span className="avatar">
                                {chosen.name
                                    .trim()
                                    .split(/\s+/)
                                    .slice(-2)
                                    .map((s) => s[0])
                                    .join('')}
                            </span>
                            <div>
                                <h2>{chosen.name}</h2>
                                <span className={'chip ' + (chosen.active ? 'green' : 'red')}>
                                    {chosen.active ? 'Đang hoạt động' : 'Bị khóa'}
                                </span>
                                <small>
                                    #{chosen.id} · {chosen.phone}
                                </small>
                            </div>
                        </div>
                        <div className="line">
                            <GraduationCap />
                            Lớp<b>{chosen.classroom || '—'}</b>
                        </div>
                        <div className="line">
                            <Shield />
                            Vai trò<b>{names[chosen.role]}</b>
                        </div>
                        <div className="line">
                            <UserRound />
                            Kết nối
                            <span className={'chip ' + (chosen.online ? 'green' : '')}>
                                {chosen.online ? 'Online' : 'Không online'}
                            </span>
                        </div>
                        <div className="line">
                            <CalendarDays />
                            Ngày tạo<b>{date(chosen.created)}</b>
                        </div>
                        <div className="line">
                            <Clock />
                            Đăng nhập cuối<b>{date(chosen.last)}</b>
                        </div>
                        {access.manage && (
                            <div className="line">
                                <Monitor />
                                Phiên ghi nhớ<b>{chosen.sessions.length} phiên</b>
                            </div>
                        )}
                        {access.journal && access.root && (
                            <Link href={'/admin/journal?actor=' + chosen.id}>Xem nhật ký →</Link>
                        )}
                        {access.manage && chosen.role !== 'admin' && (
                            <div className="actions">
                                {access.root && (
                                    <button
                                        className="editDetails"
                                        onClick={() => {
                                            warn('')
                                            show(chosen)
                                        }}
                                    >
                                        <Pencil size={16} />
                                        Sửa tài khoản
                                    </button>
                                )}
                                <button onClick={() => change(chosen, 'reset', 'Đặt lại mật khẩu')}>
                                    <KeyRound size={16} />
                                    Đặt lại mật khẩu
                                </button>
                                <button
                                    className="danger"
                                    onClick={() =>
                                        change(
                                            chosen,
                                            chosen.active ? 'lock' : 'unlock',
                                            chosen.active ? 'Khóa' : 'Mở khóa'
                                        )
                                    }
                                >
                                    <Lock size={16} />
                                    {chosen.active ? 'Khóa' : 'Mở khóa'} tài khoản
                                </button>
                                <button onClick={() => change(chosen, 'revoke', 'Thu hồi mọi phiên')}>
                                    <LogOut size={16} />
                                    Thu hồi mọi phiên
                                </button>
                                {chosen.sessions.map((t) => (
                                    <div className="line" key={t.id}>
                                        <small>
                                            Phiên #{t.id} · hết hạn {date(t.expires)}
                                        </small>
                                        <button onClick={() => change(chosen, 'session', 'Thu hồi ghi nhớ', t.id)}>
                                            Thu hồi
                                        </button>
                                    </div>
                                ))}
                            </div>
                        )}
                    </section>
                )}
            </div>
            {edit && (
                <Modal
                    title={edit === 'new' ? 'Tạo tài khoản' : 'Sửa tài khoản'}
                    busy={busy}
                    close={() => {
                        warn('')
                        show(undefined)
                    }}
                >
                    <form className="fields" autoComplete="off" noValidate onSubmit={submit}>
                        <label>
                            Họ và tên
                            <input name="name" maxLength={150} defaultValue={edit === 'new' ? '' : edit.name} />
                        </label>
                        <label>
                            Số điện thoại
                            <input
                                name="phone"
                                type="text"
                                inputMode="numeric"
                                autoComplete="off"
                                placeholder="10 chữ số bắt đầu bằng 0"
                                onChange={({ currentTarget }) => {
                                    const phone = domesticPhone(currentTarget.value)
                                    if (/^0[0-9]{9}$/.test(phone) && phone !== currentTarget.value)
                                        currentTarget.value = phone
                                }}
                                defaultValue={edit === 'new' ? '' : edit.phone}
                            />
                        </label>
                        <label>
                            Vai trò
                            <select
                                name="role"
                                defaultValue={edit === 'new' ? 'teaching_assistant' : edit.role}
                                onChange={() => { if (warning === birthDateError) warn('') }}
                            >
                                {Object.entries(names)
                                    .filter(
                                        ([k]) =>
                                            k !== 'admin' &&
                                            (edit === 'new' || (k === 'student') === (edit.role === 'student'))
                                    )
                                    .map(([k, v]) => (
                                        <option value={k} key={k}>
                                            {v}
                                        </option>
                                    ))}
                            </select>
                        </label>
                        {edit === 'new' ? (
                            <>
                                <label className="grade">
                                    Khối khi tạo học sinh
                                    <select name="grade">
                                        {[12, 11, 10].map((g) => (
                                            <option key={g}>{g}</option>
                                        ))}
                                    </select>
                                </label>
                                <label className="grade">
                                    Ngày sinh (không bắt buộc)
                                    <BirthDateInput clearError={warning === birthDateError ? () => warn('') : undefined} />
                                </label>
                            </>
                        ) : (
                            <small>Lưu sẽ thu hồi các phiên đăng nhập cũ.</small>
                        )}
                        {warning && <p role="alert">{warning}</p>}
                        <button className="primary" disabled={busy}>
                            Lưu tài khoản
                        </button>
                    </form>
                </Modal>
            )}
            {result?.temporary_password && (
                <Modal title={'Mật khẩu tạm · #' + result.id} close={() => done(undefined)}>
                    <p>
                        {result.temporary_password === '1'
                            ? 'Học sinh đăng nhập bằng mật khẩu mặc định và phải đổi ngay khi đăng nhập.'
                            : 'Chỉ hiển thị một lần. Người dùng phải đổi mật khẩu khi đăng nhập.'}
                    </p>
                    <TemporaryPassword password={result.temporary_password} />
                </Modal>
            )}
        </>
    )
}
