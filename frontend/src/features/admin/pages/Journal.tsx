import { useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { formatDayMonthYear } from '../../../lib/date'
import { CalendarDays, ClipboardList, Download, Eye, Lock, LogIn, Pencil, Settings, X } from 'lucide-react'
import { useLiveRevision } from '../../../lib/useLiveRevision'
import { adminApi, message, useRead } from '../services/admin'
import { names, type Entry, type Journal as Log } from '../types/admin'
import {
    button,
    cellButton,
    chip,
    closeDetail,
    date,
    detailLine,
    details,
    detailValue,
    empty,
    Load,
    Pages,
    panel,
    primary,
    secondary,
    splitTable,
    Stat,
    tableChip,
    Title,
    tones,
    type Tone,
} from '../components/Widgets'

const field = '[flex:1_1_112px]'
const picker =
    '[&::-webkit-calendar-picker-indicator]:absolute [&::-webkit-calendar-picker-indicator]:inset-0 [&::-webkit-calendar-picker-indicator]:m-0 [&::-webkit-calendar-picker-indicator]:h-full [&::-webkit-calendar-picker-indicator]:w-full [&::-webkit-calendar-picker-indicator]:p-0 [&::-webkit-calendar-picker-indicator]:cursor-pointer'
const toolButton = button + ' max-[720.98px]:flex-auto'
const toolSelect = 'max-[720.98px]:flex-auto'
const diffBox = 'flex-1 rounded-[14px] [padding:9px_6px] text-center'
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

function JournalDate({ label: text, value, onChange }: { label: string; value: string; onChange: (day: string) => void }) {
    const iso = toIsoDay(value)
    return (
        <div className="relative [flex:1_1_137px]">
            <label className={field}>
                {text}
                <input
                    className="[padding-inline:9px_34px]!"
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
            <span className="absolute [inset:auto_0_0_auto] grid h-[40px] w-[34px] place-items-center focus-within:rounded-[8px] focus-within:[outline:2px_solid_#095cdd]">
                <CalendarDays size={16} aria-hidden="true" />
                <input
                    className={'absolute inset-0 h-full cursor-pointer p-0! opacity-0 ' + picker}
                    type="date"
                    aria-label={`Chọn lịch – ${text}`}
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
    const revision = useLiveRevision(true, 'admin_journal', 'admin_access')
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
    const endpoint = '/admin/journal'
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
            <div className="grid min-[1261px]:gap-[9px] max-[1260.98px]:gap-[var(--gap)] min-[721px]:grid-cols-[repeat(4,minmax(0,1fr))] max-[720.98px]:grid-cols-[repeat(2,minmax(0,1fr))]">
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
                        color={(['blue', 'purple', 'red', 'green'] as Tone[])[i]}
                        kind="journal"
                    />
                ))}
            </div>
            <section className={panel + ' flex flex-wrap items-end gap-[9px] min-[1261px]:col-span-full'}>
                <JournalDate label="Từ ngày" value={fields.start} onChange={(day) => update('start', day)} />
                <JournalDate label="Đến ngày" value={fields.end} onChange={(day) => update('end', day)} />
                {root && (
                    <label className={field}>
                        Vai trò
                        <select className={toolSelect} value={filters.role} onChange={(e) => update('role', e.target.value)}>
                            <option value="">Tất cả</option>
                            {Object.entries(names).map(([v, k]) => (
                                <option key={v} value={v}>
                                    {k}
                                </option>
                            ))}
                        </select>
                    </label>
                )}
                <label className={field}>
                    Phân hệ
                    <select className={toolSelect} value={filters.area} onChange={(e) => update('area', e.target.value)}>
                        <option value="">Tất cả</option>
                        {areas
                            .filter((x) => root || !['Tài chính', 'Quản trị', 'Cấu hình'].includes(x))
                            .map((x) => (
                                <option key={x}>{x}</option>
                            ))}
                    </select>
                </label>
                <label className={field}>
                    Kết quả
                    <select className={toolSelect} value={filters.result} onChange={(e) => update('result', e.target.value)}>
                        <option value="">Tất cả</option>
                        <option value="ok">Thành công</option>
                        <option value="failed">Thất bại / bị từ chối</option>
                    </select>
                </label>
                <label className={field}>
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
                <label className={field}>
                    Từ khóa
                    <input
                        type="search"
                        placeholder={root ? 'Tên, thao tác, IP…' : 'Thao tác…'}
                        value={filters.query}
                        onChange={(e) => update('query', e.target.value)}
                    />
                </label>
                {filters.actor && (
                    <button className={toolButton + ' ' + secondary} onClick={() => update('actor', '')}>
                        #{filters.actor} ×
                    </button>
                )}
                <button
                    className={toolButton + ' ' + secondary}
                    onClick={() => {
                        set(initial())
                        go(1)
                    }}
                >
                    Đặt lại
                </button>
                <button
                    className={toolButton + ' ' + primary}
                    disabled={!valid || !data?.total || exporting}
                    onClick={download}
                >
                    <Download size={16} />
                    Xuất CSV
                </button>
            </section>
            {warning && (
                <p className="min-[1261px]:col-span-full" role="alert">
                    {warning}
                </p>
            )}
            {!valid ? (
                <p className="min-[1261px]:col-span-full" role="alert">{!filters.start || !filters.end ? 'Nhập ngày hợp lệ theo DD/MM/YYYY.' : 'Từ ngày phải trước hoặc trùng Đến ngày.'}</p>
            ) : !data ? (
                <Load error={error} className="min-[1261px]:col-span-full" />
            ) : (
                <div className="grid items-stretch gap-[var(--gap)] min-[1261px]:col-span-full min-[1261px]:grid-cols-[minmax(0,1fr)_minmax(330px,33%)] max-[1260.98px]:grid-cols-[minmax(0,1fr)]">
                    <section className={panel}>
                        <Title icon={ClipboardList}>
                            Nhật ký {root ? 'hoạt động' : 'của tôi'} ({data.total})
                        </Title>
                        <div className="overflow-auto">
                            <table
                                className={
                                    splitTable +
                                    ' max-[1500.98px]:[&_tr>:nth-child(6):not(:last-child)]:hidden max-[720.98px]:[&_tr>:is(:first-child,:nth-child(3),:nth-child(5))]:hidden'
                                }
                            >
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
                                                        'w-[max-content] items-center rounded-[18px] whitespace-nowrap [background:var(--tint)] text-[color:var(--tone)]! font-[600]! min-[721px]:[padding:2px_10px] max-[720.98px]:[padding:3px_5px] max-[720.98px]:text-[11px]! ' +
                                                        tones[r.role === 'teacher' ? 'orange' : r.role === 'admin' ? 'purple' : 'blue']
                                                    }
                                                >
                                                    {r.role && names[r.role]}
                                                </small>
                                            </td>
                                            <td>{r.area}</td>
                                            <td>
                                                <span
                                                    className={chip(
                                                        r.action === 'Khóa' ? 'red' : r.action === 'Đăng nhập' ? 'green' : '',
                                                        tableChip
                                                    )}
                                                >
                                                    {r.action}
                                                </span>
                                            </td>
                                            <td>
                                                <span className={chip(r.status < 400 ? 'green' : 'red', tableChip)}>
                                                    {outcome(r.status)}
                                                </span>
                                            </td>
                                            {root && <td>{r.ip || '—'}</td>}
                                            <td>
                                                <button
                                                    className={cellButton}
                                                    aria-label={'Chi tiết #' + r.id}
                                                    onClick={() => choose(r.id)}
                                                >
                                                    <Eye size={17} />
                                                </button>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                        {!row && <p className={empty}>Không có sự kiện phù hợp</p>}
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
                        <section className={row.id === selected ? details.opened : details.closed}>
                            <Title
                                icon={ClipboardList}
                                variant="detail"
                                extra={
                                    <button className={closeDetail} aria-label="Đóng" onClick={() => choose(undefined)}>
                                        <X size={18} />
                                    </button>
                                }
                            >
                                Chi tiết sự kiện #{row.id}
                            </Title>
                            <h3 className="rounded-[12px] [background:#ecf4ff] p-[16px] text-[#133a72]">
                                {row.action} · {row.area}
                            </h3>
                            <div className={detailLine}>
                                Thời gian<b className={detailValue}>{date(row.at)}</b>
                            </div>
                            <div className={detailLine}>
                                Người thực hiện<b className={detailValue}>{row.name || '—'}</b>
                            </div>
                            <div className={detailLine}>
                                Vai trò<b className={detailValue}>{row.role ? names[row.role] : '—'}</b>
                            </div>
                            {root && (
                                <div className={detailLine}>
                                    Địa chỉ IP<b className={detailValue}>{row.ip || '—'}</b>
                                </div>
                            )}
                            <div className={detailLine}>
                                Đối tượng<b className={detailValue}>{row.target}</b>
                            </div>
                            {row.trace && (
                                <div className={detailLine}>
                                    Mã truy vết<b className={detailValue} style={{ overflowWrap: 'anywhere' }}>{row.trace}</b>
                                </div>
                            )}
                            <div className={detailLine}>
                                Kết quả
                                <b className={detailValue}>
                                    {outcome(row.status)} ({row.status})
                                </b>
                            </div>
                            {Object.entries(row.changes).map(([key, [before, after]]) => (
                                <div key={key}>
                                    <h3>{key}</h3>
                                    <div className="flex items-stretch gap-[16px]">
                                        <div className={diffBox + ' [background:#fff1f3] text-[#a91831]'}>
                                            Trước
                                            <br />
                                            {display(before)}
                                        </div>
                                        <div className={diffBox + ' [background:#e3fbef] text-[#096241]'}>
                                            Sau
                                            <br />
                                            {display(after)}
                                        </div>
                                    </div>
                                </div>
                            ))}
                            <p className="mt-[20px] rounded-[12px] [background:#ecf4ff] p-[16px] text-[13px] text-[#133a72]">
                                Mật khẩu, mã truy cập và nội dung bài làm được loại khỏi nhật ký quản trị.
                            </p>
                        </section>
                    )}
                </div>
            )}
        </>
    )
}
