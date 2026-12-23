import { useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { formatDayMonthYear } from '../../../lib/date'
import { CalendarDays, ClipboardList, Download, Eye, Lock, LogIn, Pencil, Settings, X } from 'lucide-react'
import { useLiveRevision } from '../../../lib/useLiveRevision'
import { adminApi, message, useRead } from '../services/admin'
import { names, type Entry, type Journal as Log } from '../types/admin'
import { date, Load, Pages, Stat, Title } from '../components/Widgets'

const isoDay = (offset: number) => new Date(Date.now() + 7 * 3600000 - offset * 86400000).toISOString().slice(0, 10)
const initial = () => ({
    start: formatDayMonthYear(isoDay(6)),
    end: formatDayMonthYear(isoDay(0)),
    role: '',
    area: '',
    action: '',
    result: '',
    query: '',
    actor: '',
})
function toIsoDay(text: string) {
    if (!/^\d{2}\/\d{2}\/\d{4}$/.test(text)) return ''
    const iso = text.split('/').reverse().join('-')
    const day = new Date(iso)
    return !iso.startsWith('0000') && Number.isFinite(day.getTime()) && day.toISOString().startsWith(iso) ? iso : ''
}

function JournalDate({ label, value, onChange }: { label: string; value: string; onChange: (day: string) => void }) {
    const iso = toIsoDay(value)
    return (
        <div className="journal-date">
            <label>
                {label}
                <input
                    type="text"
                    inputMode="numeric"
                    placeholder="DD/MM/YYYY"
                    value={value}
                    aria-invalid={!iso}
                    onChange={({ target }) => {
                        const text = target.value
                        const parts = text.match(/^(\d{2})\/?(\d{1,2})(\d{0,4})$/)
                        onChange(parts ? parts.slice(1).filter(Boolean).join('/') : text)
                    }}
                />
            </label>
            <span>
                <CalendarDays size={16} aria-hidden="true" />
                <input
                    type="date"
                    aria-label={`Chọn lịch – ${label}`}
                    value={iso}
                    onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault()
                            event.currentTarget.showPicker?.()
                        }
                    }}
                    onChange={(e) => onChange(formatDayMonthYear(e.target.value))}
                />
            </span>
        </div>
    )
}

const outcome = (n: number) => (n < 400 ? 'Thành công' : [401, 403].includes(n) ? 'Từ chối' : 'Thất bại')
const display = (x: unknown) =>
    x == null
        ? '—'
        : typeof x === 'boolean'
          ? x
              ? 'Bật'
              : 'Tắt'
          : typeof x === 'object'
            ? JSON.stringify(x)
            : String(x)
const areas = [
    'Tài khoản',
    'Học sinh',
    'Lớp học',
    'Điểm danh',
    'Kỳ thi',
    'Kho đề',
    'Buổi học',
    'Tài liệu',
    'Tự luyện',
    'Lịch học',
    'Câu hỏi',
    'Điểm số',
    'Tài chính',
    'Quản trị',
    'Cấu hình',
    'Khác',
]

export function Journal({ root, refresh }: { root: boolean; refresh: number }) {
    const revision = useLiveRevision(true, root ? 'admin_journal' : 'journal', 'admin_access')
    const params = useSearchParams()
    const [fields, set] = useState(() => ({ ...initial(), actor: params.get('actor') || '' }))
    const filters = { ...fields, start: toIsoDay(fields.start), end: toIsoDay(fields.end) }
    const [page, go] = useState(1)
    const [size, resize] = useState(8)
    const [selected, choose] = useState<number>()
    const [exporting, wait] = useState(false)
    const [warning, warn] = useState('')
    function update(key: string, value: string) {
        set({ ...fields, [key]: value })
        go(1)
        choose(undefined)
    }
    const endpoint = root ? '/admin/journal' : '/teacher/journal'
    const url = endpoint + '?' + new URLSearchParams(Object.entries(filters).filter(([, v]) => !!v))
    const valid = filters.start && filters.end && filters.start <= filters.end
    const { data, error } = useRead<Log>(valid ? url + '&page=' + page + '&size=' + size : null, refresh + revision)
    const row = data?.items.find((x) => x.id === selected) ?? data?.items[0]
    async function download() {
        wait(true)
        warn('')
        try {
            const rows: Entry[] = []
            let total = 0
            for (let i = 1; i <= 100; i++) {
                const res = await adminApi.get<Log>(url + '&page=' + i + '&size=500')
                if (i === 1) total = res.data.total
                if (total > 50000 || total !== res.data.total) throw new Error('range')
                rows.push(...res.data.items)
                if (rows.length === total) break
            }
            if (new Set(rows.map((x) => x.id)).size !== total) throw new Error('range')
            const csv = [
                [
                    'Thời gian',
                    'Người thực hiện',
                    'Vai trò',
                    'Nghiệp vụ',
                    'Hành động',
                    'Đối tượng',
                    'Kết quả',
                    'IP',
                    'Mã truy vết',
                ],
                ...rows.map((r) => [
                    date(r.at),
                    r.name || '',
                    r.role ? names[r.role] : '',
                    r.area,
                    r.action,
                    r.target,
                    outcome(r.status),
                    r.ip || '',
                    r.trace || '',
                ]),
            ]
                .map((line) =>
                    line.map((v) => '"' + (/^[\s]*[=+@-]/.test(v) ? "'" : '') + v.replaceAll('"', '""') + '"').join(',')
                )
                .join('\r\n')
            const params = { start: filters.start, end: filters.end, rows: rows.length }
            await adminApi.post(endpoint + '/export', null, { params })
            const a = document.createElement('a')
            a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }))
            a.download = 'nhat-ky-' + filters.end + '.csv'
            a.click()
            window.setTimeout(() => URL.revokeObjectURL(a.href), 2000)
        } catch (e) {
            warn(
                e instanceof Error && e.message === 'range'
                    ? 'Dữ liệu đã đổi hoặc vượt 50.000 dòng. Thu hẹp khoảng ngày rồi thử lại.'
                    : message(e)
            )
        } finally {
            wait(false)
        }
    }
    const stats = data?.counts
    return (
        <>
            <div className="stats four">
                {[
                    ['Đăng nhập', LogIn],
                    ['Cập nhật', Pencil],
                    ['Khóa', Lock],
                    ['Cập nhật cấu hình', Settings],
                ].slice(0, root ? 4 : 3).map(([label, icon], i) => (
                    <Stat
                        key={i}
                        title={i === 3 ? 'Cấu hình hệ thống' : i === 2 ? 'Khóa tài khoản' : String(label)}
                        icon={icon as typeof LogIn}
                        value={stats ? stats[String(label)] || 0 : '—'}
                        note="Trong bộ lọc"
                        color={['blue', 'purple', 'red', 'green'][i]}
                    />
                ))}
            </div>
            <section className="box tools">
                <JournalDate label="Từ ngày" value={fields.start} onChange={(day) => update('start', day)} />
                <JournalDate label="Đến ngày" value={fields.end} onChange={(day) => update('end', day)} />
                {root && (
                    <label>
                        Vai trò
                        <select value={filters.role} onChange={(e) => update('role', e.target.value)}>
                            <option value="">Tất cả</option>
                            {Object.entries(names).map(([v, k]) => (
                                <option key={v} value={v}>
                                    {k}
                                </option>
                            ))}
                        </select>
                    </label>
                )}
                <label>
                    Phân hệ
                    <select value={filters.area} onChange={(e) => update('area', e.target.value)}>
                        <option value="">Tất cả</option>
                        {areas
                            .filter((x) => root || !['Tài chính', 'Quản trị', 'Cấu hình'].includes(x))
                            .map((x) => (
                                <option key={x}>{x}</option>
                            ))}
                    </select>
                </label>
                <label>
                    Kết quả
                    <select value={filters.result} onChange={(e) => update('result', e.target.value)}>
                        <option value="">Tất cả</option>
                        <option value="ok">Thành công</option>
                        <option value="failed">Thất bại / bị từ chối</option>
                    </select>
                </label>
                <label>
                    Hành động
                    <input
                        value={filters.action}
                        list="log-actions"
                        placeholder="Tất cả"
                        onChange={(e) => update('action', e.target.value)}
                    />
                    <datalist id="log-actions">
                        {Object.keys(stats || {}).map((x) => (
                            <option key={x}>{x}</option>
                        ))}
                    </datalist>
                </label>
                <label>
                    Từ khóa
                    <input
                        type="search"
                        placeholder={root ? 'Tên, thao tác, IP…' : 'Thao tác…'}
                        value={filters.query}
                        onChange={(e) => update('query', e.target.value)}
                    />
                </label>
                {filters.actor && <button onClick={() => update('actor', '')}>#{filters.actor} ×</button>}
                <button
                    onClick={() => {
                        set(initial())
                        go(1)
                    }}
                >
                    Đặt lại
                </button>
                <button className="primary" disabled={!valid || !data?.total || exporting} onClick={download}>
                    <Download size={16} />
                    Xuất CSV
                </button>
            </section>
            {warning && <p role="alert">{warning}</p>}
            {!valid ? (
                <p role="alert">{!filters.start || !filters.end ? 'Nhập ngày hợp lệ theo DD/MM/YYYY.' : 'Từ ngày phải trước hoặc trùng Đến ngày.'}</p>
            ) : !data ? (
                <Load error={error} />
            ) : (
                <div className="split">
                    <section className="box">
                        <Title icon={ClipboardList}>
                            Nhật ký {root ? 'hoạt động' : 'của tôi'} ({data.total})
                        </Title>
                        <div className="scroll">
                            <table>
                                <thead>
                                    <tr>
                                        {[
                                            'Thời gian',
                                            'Người thực hiện',
                                            'Phân hệ',
                                            'Hành động',
                                            'Kết quả',
                                            ...(root ? ['Địa chỉ IP'] : []),
                                            'Chi tiết',
                                        ].map((x) => (
                                            <th key={x}>{x}</th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody>
                                    {data.items.map((r) => (
                                        <tr key={r.id} aria-selected={r === row} onClick={() => choose(r.id)}>
                                            <td>{date(r.at)}</td>
                                            <td>
                                                <b>{r.name || 'Chưa xác định'}</b>
                                                <small
                                                    className={
                                                        'chip ' +
                                                        (r.role === 'teacher'
                                                            ? 'orange'
                                                            : r.role === 'admin'
                                                              ? 'purple'
                                                              : '')
                                                    }
                                                >
                                                    {r.role && names[r.role]}
                                                </small>
                                            </td>
                                            <td>{r.area}</td>
                                            <td>
                                                <span
                                                    className={
                                                        'chip ' +
                                                        (r.action === 'Khóa'
                                                            ? 'red'
                                                            : r.action === 'Đăng nhập'
                                                              ? 'green'
                                                              : '')
                                                    }
                                                >
                                                    {r.action}
                                                </span>
                                            </td>
                                            <td>
                                                <span className={'chip ' + (r.status < 400 ? 'green' : 'red')}>
                                                    {outcome(r.status)}
                                                </span>
                                            </td>
                                            {root && <td>{r.ip || '—'}</td>}
                                            <td>
                                                <button aria-label={'Chi tiết #' + r.id} onClick={() => choose(r.id)}>
                                                    <Eye size={17} />
                                                </button>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                        {!row && <p className="empty">Không có sự kiện phù hợp</p>}
                        <Pages
                            page={page}
                            size={size}
                            total={data.total}
                            change={go}
                            resize={(n) => {
                                resize(n)
                                go(1)
                            }}
                        />
                    </section>
                    {row && (
                        <section className={'box details ' + (row.id === selected ? 'opened' : '')}>
                            <Title
                                icon={ClipboardList}
                                extra={
                                    <button className="closeDetail" aria-label="Đóng" onClick={() => choose(undefined)}>
                                        <X size={18} />
                                    </button>
                                }
                            >
                                Chi tiết sự kiện #{row.id}
                            </Title>
                            <h3 className="eventTitle">
                                {row.action} · {row.area}
                            </h3>
                            <div className="line">
                                Thời gian<b>{date(row.at)}</b>
                            </div>
                            <div className="line">
                                Người thực hiện<b>{row.name || '—'}</b>
                            </div>
                            <div className="line">
                                Vai trò<b>{row.role ? names[row.role] : '—'}</b>
                            </div>
                            {root && (
                                <div className="line">
                                    Địa chỉ IP<b>{row.ip || '—'}</b>
                                </div>
                            )}
                            <div className="line">
                                Đối tượng<b>{row.target}</b>
                            </div>
                            {row.trace && (
                                <div className="line">
                                    Mã truy vết<b style={{ overflowWrap: 'anywhere' }}>{row.trace}</b>
                                </div>
                            )}
                            <div className="line">
                                Kết quả
                                <b>
                                    {outcome(row.status)} ({row.status})
                                </b>
                            </div>
                            {Object.entries(row.changes).map(([key, [before, after]]) => (
                                <div key={key}>
                                    <h3>{key}</h3>
                                    <div className="diff">
                                        <div>
                                            Trước
                                            <br />
                                            {display(before)}
                                        </div>
                                        <div>
                                            Sau
                                            <br />
                                            {display(after)}
                                        </div>
                                    </div>
                                </div>
                            ))}
                            <p className="privacy">
                                Mật khẩu, mã truy cập và nội dung bài làm được loại khỏi nhật ký quản trị.
                            </p>
                        </section>
                    )}
                </div>
            )}
        </>
    )
}
