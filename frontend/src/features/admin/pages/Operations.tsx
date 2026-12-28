import { useState } from 'react'
import { Database, DatabaseBackup, Folder, CodeXml, Layers, Brush, TriangleAlert, ChartSpline, CalendarDays, CircleCheck, CircleX, ShieldCheck, ExternalLink, Leaf, Trash2 } from 'lucide-react'
import { Chart, Ring } from '../components/Charts'
import {
    chip,
    date,
    empty,
    feedback,
    Load,
    Modal,
    num,
    opLine,
    panel,
    Period,
    Stat,
    Title,
    tones,
    type Tone,
} from '../components/Widgets'
import { useLiveRevision } from '../../../lib/useLiveRevision'
import { useRead } from '../services/admin'

const labels = {
    mysql: 'MySQL đang chạy',
    uploads: 'Tệp đã tải lên',
    podman: 'Image và container',
    volumes: 'Volume khác',
    backups: 'Sao lưu VPS',
    logs: 'Log VPS và vận hành',
    software: 'Phần mềm hệ thống',
    cache: 'Bộ nhớ đệm VPS',
    releases: 'Mã triển khai',
}
type Backup = { at: number; database: number; files: number }
type DailyBackup = Backup & { complete: boolean }
type Report = {
    groups: Record<keyof typeof labels, number> | null
    at: number
    versions: { version: number; present: boolean; web: number; api: number; sweeper: number }[]
    backups: Backup[]
    daily?: DailyBackup[] | null
    history: Record<string, number>
    cleanup: { enabled: boolean; delta: number | null; log: { at: number; removed: number; delta: number | null }[] }
}
type Data = {
    disk_threshold: number
    now: number
    used: number
    total: number
    files: number
    database: number | null
    report: Report | null
}
const card = panel + ' wrap-anywhere'
const opLink = 'inline-flex items-center gap-[6px] font-[650] text-[#065ee4]'
const smallButton = 'rounded-[9px] [padding:4px_12px] text-[12px] font-[650] max-[1450.98px]:px-[6px]'
const tableChip = { pad: '[padding:1px_10px]', dot: 'hide' as const, extra: 'min-h-[21px]' }
// Nhãn trong dòng phiên bản: phiên bản đầu dùng màu theo trạng thái, các phiên bản sau dùng nền xám.
function versionChip(first: boolean, tone: Tone, status = false) {
    return (
        'm-0 inline-flex min-h-[21px] items-center justify-center whitespace-nowrap rounded-[18px] text-[12px] font-[600] min-[651px]:min-w-[65px] min-[651px]:[padding:1px_10px] max-[650.98px]:min-w-0 max-[650.98px]:[padding:2px_5px] ' +
        tones[tone] +
        (first ? ' [background:var(--tint)] text-[color:var(--tone)]' : ' [background:#e9eef8] text-[#344365]') +
        (status
            ? " before:mr-[5px] before:block before:h-[8px] before:w-[8px] before:rounded-[50%] before:[background:currentcolor] before:content-['']" +
              (tone === 'green' || tone === 'red' ? ' gap-[6px]' : '')
            : '')
    )
}
const cleanupRow =
    'flex min-h-[31px] items-center gap-[6px] text-[13px] font-[550] text-[#081635] [border-bottom:1px_solid_#e2e9f5] last:[border:none] max-[780.98px]:flex-wrap max-[780.98px]:[padding:5px_0]'
const mark = 'mr-[5px] grid h-[21px] flex-none place-items-center rounded-[9px] text-[#112650] min-[781px]:w-[40px] max-[780.98px]:w-[26px]'
const successMark = mark + ' [background:linear-gradient(90deg,#effbf5,#dff8ea,#effbf5)]'
const markIcon = 'h-[19px] w-[19px]'
const levelTones: Record<string, string> = {
    ok: '[--ink:#087539] [--shade:#dcf8e6]',
    warn: '[--ink:#aa6000] [--shade:#fff0ca]',
    error: '[--ink:#ce0e29] [--shade:#ffdee4]',
}
const eventIcon = 'h-[17px] w-[17px] [stroke-width:2.2px]'
const shade = '[background:linear-gradient(100deg,white_-60%,var(--shade),white_165%)] text-[color:var(--ink)]'
const gb = (v: number) => v / 1024 ** 3
function bytes(v?: number | null) {
    if (v == null) return '—'
    const i = Math.min(4, Math.max(0, Math.floor(Math.log2(Math.abs(v) || 1) / 10)))
    return num(v / 1024 ** i) + ' ' + ['B', 'KiB', 'MiB', 'GiB', 'TiB'][i]
}
const stamp = (t?: number) => (t ? date(new Date(t * 1000).toISOString()) : '—')
export function Operations({ refresh }: { refresh: number }) {
    const revision = useLiveRevision(true, 'admin_operations', 'admin_access')
    const { data, error } = useRead<Data>('/admin/operations', refresh + revision, true)
    const [backup, inspect] = useState<(Backup & { complete: boolean; daily: boolean })>()
    const [parts, expand] = useState(false)
    const [check, verify] = useState(false)
    const [all, show] = useState(false)
    const [days, period] = useState('30')
    const [filter, choose] = useState('all')
    const [logs, open] = useState(false)
    const firstDay = !!data?.report && Object.keys(data.report.history).length < 2
    const recent = useRead<{ samples: { at: string; used: number }[] }>(
        firstDay ? '/admin/monitor?minutes=1440' : null,
        refresh + revision,
        true
    )
    if (!data) return <Load error={error} />
    const { report: r, used, total, files, database, now } = data
    const versions = r?.versions ?? [],
        backups = [
            ...(r?.daily ?? []).map(b => ({ ...b, daily: true })),
            ...(r?.backups ?? []).map(b => ({ ...b, daily: false, complete: !!(b.database && b.files) })),
        ].sort((a, b) => b.at - a.at),
        latest = backups[0],
        daily = r?.daily?.[0],
        cleanup = r?.cleanup,
        last = cleanup?.log[0]
    const ready = versions.slice(1).filter((v) => v.present).length
    const stale = r && now - r.at > 900
    const groups = r?.groups
    const breakdown: [string, number][] =
        groups && !stale ? (Object.keys(labels) as (keyof typeof labels)[]).map((k) => [labels[k], groups[k]]) : []
    const other = used - breakdown.reduce((s, [, n]) => s + n, 0)
    const alerts: [string, string, string, number?][] = []
    if (!r || stale)
        alerts.push(['warn', 'Báo cáo VPS', r ? 'Quá 15 phút chưa cập nhật' : 'Chưa nhận được báo cáo', r?.at])
    if (r && !stale) {
        if (!r.daily)
            alerts.push(['warn', 'Sao lưu tự động', 'Chưa đọc được danh sách bản sao lưu hằng ngày trên VPS.'])
        else if (!daily)
            alerts.push(['error', 'Sao lưu tự động', 'Chưa có bản sao lưu hằng ngày trên VPS.'])
        else if (!daily.complete)
            alerts.push(['error', 'Sao lưu tự động thiếu dữ liệu', 'Thiếu dữ liệu SQL hoặc tệp đính kèm.', daily.at])
        else if (now - daily.at > 86400)
            alerts.push(['warn', 'Sao lưu quá hạn', 'Đã quá 24 giờ từ bản tự động gần nhất trên VPS.', daily.at])
        else
            alerts.push([
                'ok',
                'Sao lưu tự động',
                'Bản hằng ngày trên VPS có đủ các khối dữ liệu.',
                daily.at,
            ])
        const archive = r.backups[0]
        if (archive && (!archive.database || !archive.files))
            alerts.push(['error', 'Bản lưu thủ công thiếu tệp', 'Thiếu bản SQL hoặc tệp nén trên VPS.', archive.at])
        if (versions[0])
            alerts.push([
                versions[0].present ? 'ok' : 'error',
                'Phiên bản hiện tại',
                'Web rt' + versions[0].web + ' · API rt' + versions[0].api + ' · Sweeper rt' + versions[0].sweeper,
                r.at,
            ])
        alerts.push([
            ready < 3 ? 'warn' : 'ok',
            ready === 3 ? 'Đủ phiên bản rollback' : 'Thiếu bản rollback',
            ready +
                ' bản dự phòng ' +
                versions
                    .slice(1)
                    .filter((v) => v.present)
                    .map((v) => 'rt' + v.version)
                    .join(', '),
            r.at,
        ])
        alerts.push([
            cleanup?.enabled ? 'ok' : 'warn',
            'Tự động dọn dẹp',
            cleanup?.enabled ? 'Bộ hẹn giờ đang hoạt động.' : 'Kiểm tra bộ hẹn giờ.',
            r.at,
        ])
        if (last) alerts.push(['ok', 'Dọn dẹp hoàn tất', 'Đã dọn ' + last.removed + ' mục sau triển khai.', last.at])
    }
    const high = (used * 100) / total >= data.disk_threshold
    alerts.push([
        high ? 'warn' : 'ok',
        high ? 'Ổ đĩa sắp đầy' : 'Dung lượng ổ đĩa',
        'Đã dùng ' + num((used * 100) / total) + '% (' + bytes(used) + ' / ' + bytes(total) + ').',
        now,
    ])
    const rank = ['error', 'warn', 'ok']
    alerts.sort((a, b) => rank.indexOf(a[0]) - rank.indexOf(b[0]))
    function age(t?: number) {
        if (!t) return '—'
        const minutes = Math.floor((now - t) / 60)
        return minutes < 1
            ? 'Vừa xong'
            : minutes < 60
              ? minutes + ' phút trước'
              : minutes < 1440
                ? Math.floor(minutes / 60) + ' giờ trước'
                : Math.floor(minutes / 1440) + ' ngày trước'
    }
    const levels: Record<string, string> = { all: 'Tất cả', error: 'Lỗi', warn: 'Cảnh báo', ok: 'Ổn định' }
    const tabs = Object.fromEntries(
        Object.entries(levels).map(([k, label]) => [
            k,
            label + ' (' + alerts.filter((a) => k === 'all' || a[0] === k).length + ')',
        ])
    )
    const filtered = alerts.filter((a) => filter === 'all' || a[0] === filter)
    const points: [string, number][] = Object.entries(r?.history ?? {})
        .filter(
            ([day]) =>
                Date.parse(day) >= Date.parse(new Date(now * 1000).toISOString().slice(0, 10)) - (+days - 1) * 86400000
        )
        .sort()
        .map(([day, n]) => [day.slice(5).split('-').reverse().join('/'), gb(n)])
    const hourly: [string, number][] =
        recent.data?.samples
            .filter((s) => Number.isFinite(s.used))
            .map((s) => [stamp(Date.parse(s.at) / 1000).split(' ')[0], gb(s.used)]) ?? []
    const today = firstDay && hourly.length > 1
    return (
        <>
            {(error || stale || !r) && (
                <div className={feedback} role="status">
                    {error ||
                        (!r
                            ? 'Chưa có báo cáo VPS. Chỉ số tệp và ổ đĩa vẫn lấy từ máy chủ API.'
                            : 'Báo cáo VPS đã cũ · ' + stamp(r.at))}
                </div>
            )}
            <div className="grid gap-[var(--gap)] min-[1261px]:grid-cols-[repeat(6,minmax(0,1fr))] min-[721px]:max-[1260.98px]:grid-cols-[repeat(3,minmax(0,1fr))] max-[720.98px]:grid-cols-[repeat(2,minmax(0,1fr))]">
                <Stat
                    icon={DatabaseBackup}
                    title="Sao lưu gần nhất"
                    value={
                        latest
                            ? (stamp(latest.at).split(' ')[1] === stamp(now).split(' ')[1]
                                  ? 'Hôm nay'
                                  : stamp(latest.at).split(' ')[1]?.slice(0, 5)) +
                              ', ' +
                              stamp(latest.at).split(' ')[0]
                            : '—'
                    }
                    note={
                        latest ? (
                            latest.complete ? (
                                <span className={chip('green', { dot: 'hide' })}>
                                    <CircleCheck size={14} className="h-[14px] w-[14px]" /> {latest.daily ? 'Tự động' : 'Đủ tệp'}
                                </span>
                            ) : (
                                <span className={chip('orange')}>Thiếu tệp</span>
                            )
                        ) : (
                            'Chưa có dữ liệu'
                        )
                    }
                    color="green"
                    kind="first"
                />
                <Stat kind="ops" icon={Database} title="Dung lượng database" value={bytes(database)} note="Ước tính cả chỉ mục" />
                <Stat
                    kind="ops"
                    icon={Folder}
                    title="Dung lượng tệp"
                    value={bytes(files)}
                    note="Tài liệu và đề thi"
                    color="purple"
                />
                <Stat
                    kind="ops"
                    icon={CodeXml}
                    title="Phiên bản hiện tại"
                    value={versions.length ? 'rt' + versions[0].version : '—'}
                    note={'Ghi nhận ' + stamp(r?.at)}
                />
                <Stat kind="ops" icon={Layers} title="Bản rollback" value={r ? ready : '—'} note="Đủ container" color="orange" />
                <Stat
                    kind="ops"
                    icon={Brush}
                    title="Đã dọn trong 30 ngày"
                    value={bytes(cleanup?.delta)}
                    note={cleanup?.delta == null ? 'Chưa đủ số đo' : 'Mức giảm ròng ổ đĩa'}
                    color="green"
                />
            </div>
            <div className="grid gap-[var(--gap)] text-[13px] min-[1151px]:grid-cols-[minmax(0,1.14fr)_minmax(0,1fr)] max-[1150.98px]:grid-cols-[minmax(0,1fr)]">
                <section className={card}>
                    <Title
                        icon={CalendarDays}
                        variant="ops"
                        extra={
                            backups.length > 4 ? (
                                <button
                                    className={
                                        'inline-flex min-h-[21px] items-center whitespace-nowrap rounded-[9px] [border:1px_solid_#bad0fa] bg-white [padding:4px_12px] text-[12px] font-[650] text-[#045ace] ' +
                                        tones.blue
                                    }
                                    onClick={() => show(!all)}
                                >
                                    {all ? 'Thu gọn' : 'Xem tất cả →'}
                                </button>
                            ) : null
                        }
                    >
                        Lịch sử sao lưu
                    </Title>
                    <div className="max-h-[505px] overflow-auto">
                        <table className="[&_:is(td,th)]:py-[5px]! [&_:is(td,th)]:text-center [&_:is(td,th)]:text-[13px]">
                            <thead>
                                <tr>
                                    <th>Thời gian</th>
                                    <th>Dung lượng DB</th>
                                    <th>Dung lượng tệp</th>
                                    <th>Trạng thái</th>
                                    <th>Thao tác</th>
                                </tr>
                            </thead>
                            <tbody>
                                {backups.slice(0, all ? undefined : 4).map((b, i) => (
                                    <tr key={i}>
                                        <td>
                                            {stamp(b.at).split(' ')[1]?.slice(0, 5)}, {stamp(b.at).split(' ')[0]}
                                        </td>
                                        <td>{bytes(b.database)}</td>
                                        <td>{bytes(b.files)}</td>
                                        <td>
                                            {b.complete ? (
                                                <span className={chip('green', tableChip)}>
                                                    <CircleCheck size={14} />
                                                    {b.daily ? 'Tự động' : 'Đủ tệp'}
                                                </span>
                                            ) : (
                                                <span className={chip('orange', tableChip)}>Thiếu tệp</span>
                                            )}
                                        </td>
                                        <td>
                                            <button className={opLink} onClick={() => inspect(b)}>
                                                Chi tiết <ExternalLink size={14} />
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </section>
                <section className={card}>
                    <Title
                        icon={Layers}
                        variant="ops"
                        extra={
                            <div className="inline-flex items-center gap-[6px]">
                                <button
                                    className={opLink + ' ' + smallButton + ' [border:1px_solid_#bad0fa] bg-white text-[#045ace]!'}
                                    onClick={() => verify(true)}
                                >
                                    <ShieldCheck size={16} /> Kiểm tra thành phần
                                </button>
                                <button
                                    className={
                                        smallButton +
                                        ' [border:1px_solid_#0b2b60] [background:linear-gradient(110deg,#0d2858,#193484)] text-white'
                                    }
                                    onClick={() => expand(!parts)}
                                >
                                    {parts ? 'Thu gọn' : 'Xem chi tiết →'}
                                </button>
                            </div>
                        }
                    >
                        Quản lý phiên bản
                    </Title>
                    {versions.map((v, i) => (
                        <details key={v.version} open={parts} className="[padding:5px_0] [border-bottom:1px_solid_#e6edf7]">
                            <summary className="grid cursor-pointer grid-cols-[18%_30%_1fr_auto] items-center justify-items-start gap-[5px] text-[color:var(--blue)] max-[650.98px]:grid-cols-[auto_auto_1fr_auto] max-[650.98px]:text-[11px]">
                                <b className={versionChip(i === 0, 'blue')}>rt{v.version}</b>{' '}
                                <span className={versionChip(i === 0, !v.present ? 'red' : i ? 'blue' : 'green', true)}>
                                    {!v.present
                                        ? 'Thiếu container'
                                        : i
                                          ? 'Dự phòng'
                                          : stale
                                            ? 'Lần ghi nhận cuối'
                                            : 'Đang chạy'}
                                </span>{' '}
                                <span className="[margin:0_12px]">
                                    Web rt{v.web} · API rt{v.api}
                                </span>
                                <b>•••</b>
                            </summary>
                            Web rt{v.web} · API rt{v.api} · Sweeper rt{v.sweeper}
                        </details>
                    ))}
                    {!versions.length && <p className={empty}>Chưa có dữ liệu phiên bản</p>}
                </section>
            </div>
            <section
                className={
                    panel +
                    ' grid items-center gap-[var(--gap)] text-[13px] min-[1151px]:grid-cols-[minmax(0,42%)_minmax(0,1fr)] max-[1150.98px]:grid-cols-[minmax(0,1fr)]'
                }
            >
                <div className="wrap-anywhere">
                    <Title
                        icon={Database}
                        variant="ops"
                        extra={
                            <span className="text-[12px] font-[550]">
                                Tổng {bytes(total)} · Đã dùng {bytes(used)} ({num((100 * used) / total)}%)
                            </span>
                        }
                    >
                        Dung lượng lưu trữ
                    </Title>
                    {breakdown.length && other >= 0 ? (
                        <Ring
                            variant="disk"
                            label="Đã dùng"
                            format={bytes}
                            items={[...breakdown, ['Khác và chưa phân loại', other]]}
                        />
                    ) : (
                        <p className={empty}>Chưa có phân loại dung lượng đồng bộ</p>
                    )}
                    <small className="block text-center text-[11px]! text-[#4a6082]!">
                        Còn trống {bytes(total - used)} · Tỷ lệ theo phần đã dùng · Cập nhật mỗi 5 phút
                    </small>
                </div>
                <div className="wrap-anywhere min-[1151px]:[border-left:1px_solid_#d8e2f6] min-[1151px]:pl-[22px] max-[1150.98px]:[border:0] max-[1150.98px]:p-0">
                    <Title
                        icon={ChartSpline}
                        variant="ops"
                        extra={
                            <Period
                                variant="disk"
                                values={{ 7: '7 ngày', 30: '30 ngày', 90: '90 ngày' }}
                                selected={days}
                                onChange={period}
                            />
                        }
                    >
                        {today ? 'Dung lượng · 24 giờ qua' : 'Tăng trưởng dung lượng'}
                    </Title>
                    <Chart variant="disk" points={today ? hourly : points} unit="GiB" zoom />
                </div>
            </section>
            <div className="grid gap-[var(--gap)] text-[13px] min-[1151px]:grid-cols-[minmax(0,33%)_minmax(0,1fr)] max-[1150.98px]:grid-cols-[minmax(0,1fr)]">
                <section className={card}>
                    <Title icon={Brush} variant="ops" iconClass="text-[#0865f7]!">
                        Tự động dọn dẹp
                    </Title>
                    <div>
                        <div className={cleanupRow}>
                            <span className={cleanup?.enabled ? successMark : mark}>
                                {cleanup?.enabled ? (
                                    <CircleCheck className={markIcon + ' [fill:#0bb061] text-white'} />
                                ) : (
                                    <TriangleAlert className={markIcon + ' text-[#e08600]'} />
                                )}
                            </span>
                            Tự động dọn sau deploy
                            {cleanup && (
                                <span
                                    role="img"
                                    aria-label={cleanup.enabled ? 'Đang bật' : 'Đang tắt'}
                                    title="Trạng thái bộ hẹn giờ trên VPS"
                                    className={
                                        "ml-auto h-[22px] w-[42px] rounded-[20px] p-[3px] after:block after:h-[16px] after:w-[16px] after:rounded-[50%] after:bg-white after:[box-shadow:0_1px_4px_#0002] after:content-[''] " +
                                        (cleanup.enabled
                                            ? '[background:linear-gradient(100deg,#0061fa,#508fff)] after:ml-auto'
                                            : '[background:#a2b2c8]')
                                    }
                                />
                            )}
                        </div>
                        <div className={cleanupRow}>
                            <span className={successMark}>
                                <CircleCheck className={markIcon + ' [fill:#0bb061] text-white'} />
                            </span>
                            Giữ <b className="rounded-[7px] [background:#ddecff] [padding:1px_7px] text-[#0454cb]">3</b> phiên
                            bản rollback
                        </div>
                        <div className={cleanupRow}>
                            <span className={mark}>
                                <CalendarDays className={markIcon} />
                            </span>
                            Lần dọn gần nhất <time className="ml-auto">{stamp(last?.at)}</time>
                        </div>
                        <div className={cleanupRow}>
                            <span className={mark}>
                                <Layers className={markIcon} />
                            </span>
                            {last?.removed ?? '—'} mục đã dọn sau triển khai
                        </div>
                        <div className={cleanupRow}>
                            <span className={mark}>
                                <Leaf className={markIcon} />
                            </span>
                            {last?.delta != null ? (
                                <>
                                    <b className="rounded-[7px] [background:#dbf7e2] [padding:1px_7px] text-[#057f39]">{bytes(last.delta)}</b> giảm ròng
                                </>
                            ) : (
                                'Chưa có số đo thu hồi'
                            )}
                            {last && (
                                <button
                                    className={
                                        opLink +
                                        ' ml-auto rounded-[9px] [border:1px_solid_#81acff] bg-white [padding:3px_12px] text-[12px]'
                                    }
                                    onClick={() => open(true)}
                                >
                                    Xem nhật ký →
                                </button>
                            )}
                        </div>
                    </div>
                </section>
                <section className={card}>
                    <Title
                        icon={TriangleAlert}
                        variant="ops"
                        iconClass="text-[#ff2837]!"
                        extra={<Period variant="levels" values={tabs} selected={filter} onChange={choose} />}
                    >
                        Cảnh báo vận hành
                    </Title>
                    {filtered.map(([level, label, note, at]) => (
                        <div
                            className={
                                'grid min-h-[26px] items-center text-[12px] text-[#081635] [border-bottom:1px_solid_#e2e9f5] last:[border:none] min-[781px]:grid-cols-[40px_minmax(0,1.05fr)_minmax(0,1.65fr)_92px_76px] min-[781px]:gap-[8px] max-[780.98px]:grid-cols-[32px_minmax(0,1fr)_auto] max-[780.98px]:[gap:3px_8px] max-[780.98px]:[padding:7px_0] ' +
                                levelTones[level]
                            }
                            key={label}
                        >
                            <span
                                className={
                                    'grid h-[21px] flex-none place-items-center rounded-[9px] min-[781px]:w-[40px] max-[780.98px]:w-[32px] ' +
                                    shade
                                }
                            >
                                {level === 'ok' ? (
                                    <CircleCheck className={eventIcon + ' [fill:#0bb061] text-white'} />
                                ) : level === 'warn' ? (
                                    <TriangleAlert className={eventIcon} />
                                ) : (
                                    <CircleX className={eventIcon} />
                                )}
                            </span>
                            <b className="text-[13px] font-[700]">{label}</b>
                            <span className="max-[780.98px]:[grid-row:2] max-[780.98px]:[grid-column:2/-1]">{note}</span>
                            <time
                                className="max-[780.98px]:[grid-row:3] max-[780.98px]:[grid-column:2/-1] max-[780.98px]:text-[#476184]"
                                title={stamp(at)}
                            >
                                {age(at)}
                            </time>
                            <strong
                                className={'rounded-[18px] [padding:1px_0] text-center font-[600] max-[780.98px]:px-[9px] ' + shade}
                            >
                                {levels[level]}
                            </strong>
                        </div>
                    ))}
                    {!filtered.length && <p className={empty}>Không có cảnh báo phù hợp</p>}
                </section>
            </div>
            {backup && (
                <Modal icon={DatabaseBackup} title="Chi tiết bản sao lưu VPS" close={() => inspect(undefined)}>
                    <p>{stamp(backup.at)} · Giờ Việt Nam</p>
                    <div className={opLine}>
                        SQL nén <b>{bytes(backup.database)}</b>
                    </div>
                    <div className={opLine}>
                        Tệp nén <b>{bytes(backup.files)}</b>
                    </div>
                    {backup.daily && <p>Bản tự động tính theo các khối đã nén và mã hóa. Các bản có thể dùng chung khối dữ liệu.</p>}
                    <p>Kiểm tra đủ tệp trên VPS chưa bao gồm bước khôi phục thử.</p>
                </Modal>
            )}
            {check && (
                <Modal icon={ShieldCheck} title="Kiểm tra thành phần" close={() => verify(false)}>
                    <p>
                        Đối chiếu container theo báo cáo VPS lúc {stamp(r?.at)}. Cần kiểm riêng tính tương thích của cơ
                        sở dữ liệu trước khi rollback.
                    </p>
                    {versions.map((v) => (
                        <div key={v.version} className={opLine}>
                            <b>rt{v.version}</b>Web rt{v.web} · API rt{v.api} · Sweeper rt{v.sweeper}
                            <span className={chip(v.present ? 'green' : 'red', { pad: '[padding:6px_10px]' })}>
                                {v.present ? 'Đủ container' : 'Thiếu container'}
                            </span>
                        </div>
                    ))}
                </Modal>
            )}
            {logs && (
                <Modal icon={Trash2} title="Nhật ký dọn dẹp" close={() => open(false)}>
                    {cleanup?.log.map((l) => (
                        <div className={opLine} key={l.at}>
                            <b>{stamp(l.at)}</b>
                            {l.removed} mục · Giảm {bytes(l.delta)}
                        </div>
                    ))}
                </Modal>
            )}
        </>
    )
}
