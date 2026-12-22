import { useState } from 'react'
import {
    Database,
    DatabaseBackup,
    Folder,
    CodeXml,
    Layers,
    Brush,
    TriangleAlert,
    ChartSpline,
    CalendarDays,
    CircleCheck,
    CircleX,
    ShieldCheck,
    ExternalLink,
    Leaf,
} from 'lucide-react'
import { Chart, date, Load, Modal, num, Period, Ring, Stat, Title } from '../components/Widgets'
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
type Report = {
    groups: Record<keyof typeof labels, number> | null
    at: number
    versions: { version: number; present: boolean; web: number; api: number; sweeper: number }[]
    backups: { at: number; database: number; files: number }[]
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
    const [backup, inspect] = useState<Report['backups'][number]>()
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
        backups = r?.backups ?? [],
        latest = backups[0],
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
        if (!latest || !latest.database || !latest.files)
            alerts.push(['error', 'Sao lưu thiếu tệp', 'Thiếu bản SQL hoặc tệp đính kèm trên VPS.', latest?.at])
        else if (now - latest.at > 86400)
            alerts.push(['warn', 'Sao lưu quá hạn', 'Đã quá 24 giờ từ bản lưu gần nhất trên VPS.', latest.at])
        else
            alerts.push([
                'ok',
                'Sao lưu đủ tệp',
                'SQL ' + bytes(latest.database) + ' và tệp nén ' + bytes(latest.files) + '.',
                latest.at,
            ])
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
                <div className="feedback" role="status">
                    {error ||
                        (!r
                            ? 'Chưa có báo cáo VPS. Chỉ số tệp và ổ đĩa vẫn lấy từ máy chủ API.'
                            : 'Báo cáo VPS đã cũ · ' + stamp(r.at))}
                </div>
            )}
            <div className="stats opStats">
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
                            latest.database && latest.files ? (
                                <span className="chip green">
                                    <CircleCheck size={14} /> Đủ tệp
                                </span>
                            ) : (
                                <span className="chip orange">Thiếu tệp</span>
                            )
                        ) : (
                            'Chưa có dữ liệu'
                        )
                    }
                    color="green"
                />
                <Stat icon={Database} title="Dung lượng database" value={bytes(database)} note="Ước tính cả chỉ mục" />
                <Stat
                    icon={Folder}
                    title="Dung lượng tệp"
                    value={bytes(files)}
                    note="Tài liệu và đề thi"
                    color="purple"
                />
                <Stat
                    icon={CodeXml}
                    title="Phiên bản hiện tại"
                    value={versions.length ? 'rt' + versions[0].version : '—'}
                    note={'Ghi nhận ' + stamp(r?.at)}
                />
                <Stat icon={Layers} title="Bản rollback" value={r ? ready : '—'} note="Đủ container" color="orange" />
                <Stat
                    icon={Brush}
                    title="Đã dọn trong 30 ngày"
                    value={bytes(cleanup?.delta)}
                    note={cleanup?.delta == null ? 'Chưa đủ số đo' : 'Mức giảm ròng ổ đĩa'}
                    color="green"
                />
            </div>
            <div className="opGrid versionsGrid">
                <section className="box">
                    <Title
                        icon={CalendarDays}
                        extra={
                            backups.length > 4 ? (
                                <button className="chip" onClick={() => show(!all)}>
                                    {all ? 'Thu gọn' : 'Xem tất cả →'}
                                </button>
                            ) : null
                        }
                    >
                        Lịch sử sao lưu
                    </Title>
                    <div className="scroll">
                        <table>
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
                                            {b.database && b.files ? (
                                                <span className="chip green">
                                                    <CircleCheck size={14} />
                                                    Đủ tệp
                                                </span>
                                            ) : (
                                                <span className="chip orange">Thiếu tệp</span>
                                            )}
                                        </td>
                                        <td>
                                            <button className="opLink" onClick={() => inspect(b)}>
                                                Chi tiết <ExternalLink size={14} />
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </section>
                <section className="box">
                    <Title
                        icon={Layers}
                        extra={
                            <div className="opButtons">
                                <button className="opLink" onClick={() => verify(true)}>
                                    <ShieldCheck size={16} /> Kiểm tra thành phần
                                </button>
                                <button onClick={() => expand(!parts)}>{parts ? 'Thu gọn' : 'Xem chi tiết →'}</button>
                            </div>
                        }
                    >
                        Quản lý phiên bản
                    </Title>
                    {versions.map((v, i) => (
                        <details key={v.version} open={parts}>
                            <summary>
                                <b className="chip">rt{v.version}</b>{' '}
                                <span className={'chip ' + (!v.present ? 'red' : i ? '' : 'green')}>
                                    {!v.present
                                        ? 'Thiếu container'
                                        : i
                                          ? 'Dự phòng'
                                          : stale
                                            ? 'Lần ghi nhận cuối'
                                            : 'Đang chạy'}
                                </span>{' '}
                                <span>
                                    Web rt{v.web} · API rt{v.api}
                                </span>
                                <b>•••</b>
                            </summary>
                            Web rt{v.web} · API rt{v.api} · Sweeper rt{v.sweeper}
                        </details>
                    ))}
                    {!versions.length && <p className="empty">Chưa có dữ liệu phiên bản</p>}
                </section>
            </div>
            <section className="box opGrid diskGrid">
                <div>
                    <Title
                        icon={Database}
                        extra={
                            <span className="diskMeta">
                                Tổng {bytes(total)} · Đã dùng {bytes(used)} ({num((100 * used) / total)}%)
                            </span>
                        }
                    >
                        Dung lượng lưu trữ
                    </Title>
                    {breakdown.length && other >= 0 ? (
                        <Ring
                            label="Đã dùng"
                            format={bytes}
                            items={[...breakdown, ['Khác và chưa phân loại', other]]}
                        />
                    ) : (
                        <p className="empty">Chưa có phân loại dung lượng đồng bộ</p>
                    )}
                    <small className="diskFree">
                        Còn trống {bytes(total - used)} · Tỷ lệ theo phần đã dùng · Cập nhật mỗi 5 phút
                    </small>
                </div>
                <div>
                    <Title
                        icon={ChartSpline}
                        extra={
                            <Period
                                values={{ 7: '7 ngày', 30: '30 ngày', 90: '90 ngày' }}
                                selected={days}
                                onChange={period}
                            />
                        }
                    >
                        {today ? 'Dung lượng · 24 giờ qua' : 'Tăng trưởng dung lượng'}
                    </Title>
                    <Chart points={today ? hourly : points} unit="GiB" zoom />
                </div>
            </section>
            <div className="opGrid maintenanceGrid">
                <section className="box">
                    <Title icon={Brush}>Tự động dọn dẹp</Title>
                    <div className="cleanupRows">
                        <div>
                            <span className={cleanup?.enabled ? 'successMark' : 'pendingMark'}>
                                {cleanup?.enabled ? <CircleCheck /> : <TriangleAlert />}
                            </span>
                            Tự động dọn sau deploy
                            {cleanup && (
                                <span
                                    role="img"
                                    aria-label={cleanup.enabled ? 'Đang bật' : 'Đang tắt'}
                                    title="Trạng thái bộ hẹn giờ trên VPS"
                                    className={'timerState ' + (cleanup.enabled ? 'on' : '')}
                                />
                            )}
                        </div>
                        <div>
                            <span className="successMark">
                                <CircleCheck />
                            </span>
                            Giữ <b className="keepCount">3</b> phiên bản rollback
                        </div>
                        <div>
                            <span>
                                <CalendarDays />
                            </span>
                            Lần dọn gần nhất <time>{stamp(last?.at)}</time>
                        </div>
                        <div>
                            <span>
                                <Layers />
                            </span>
                            {last?.removed ?? '—'} mục đã dọn sau triển khai
                        </div>
                        <div>
                            <span>
                                <Leaf />
                            </span>
                            {last?.delta != null ? (
                                <>
                                    <b className="savedBytes">{bytes(last.delta)}</b> giảm ròng
                                </>
                            ) : (
                                'Chưa có số đo thu hồi'
                            )}
                            {last && (
                                <button className="opLink" onClick={() => open(true)}>
                                    Xem nhật ký →
                                </button>
                            )}
                        </div>
                    </div>
                </section>
                <section className="box">
                    <Title icon={TriangleAlert} extra={<Period values={tabs} selected={filter} onChange={choose} />}>
                        Cảnh báo vận hành
                    </Title>
                    {filtered.map(([level, label, note, at]) => (
                        <div className={'eventRow ' + level} key={label}>
                            <span>
                                {level === 'ok' ? <CircleCheck /> : level === 'warn' ? <TriangleAlert /> : <CircleX />}
                            </span>
                            <b>{label}</b>
                            <span>{note}</span>
                            <time title={stamp(at)}>{age(at)}</time>
                            <strong>{levels[level]}</strong>
                        </div>
                    ))}
                    {!filtered.length && <p className="empty">Không có cảnh báo phù hợp</p>}
                </section>
            </div>
            {backup && (
                <Modal title="Chi tiết bản sao lưu VPS" close={() => inspect(undefined)}>
                    <p>{stamp(backup.at)} · Giờ Việt Nam</p>
                    <div className="opLine">
                        SQL nén <b>{bytes(backup.database)}</b>
                    </div>
                    <div className="opLine">
                        Tệp nén <b>{bytes(backup.files)}</b>
                    </div>
                    <p>Đủ tệp chưa xác nhận khả năng phục hồi. Chỉ bao gồm bản lưu trên VPS.</p>
                </Modal>
            )}
            {check && (
                <Modal title="Kiểm tra thành phần" close={() => verify(false)}>
                    <p>
                        Đối chiếu container theo báo cáo VPS lúc {stamp(r?.at)}. Cần kiểm riêng tính tương thích của cơ
                        sở dữ liệu trước khi rollback.
                    </p>
                    {versions.map((v) => (
                        <div key={v.version} className="opLine">
                            <b>rt{v.version}</b>Web rt{v.web} · API rt{v.api} · Sweeper rt{v.sweeper}
                            <span className={'chip ' + (v.present ? 'green' : 'red')}>
                                {v.present ? 'Đủ container' : 'Thiếu container'}
                            </span>
                        </div>
                    ))}
                </Modal>
            )}
            {logs && (
                <Modal title="Nhật ký dọn dẹp" close={() => open(false)}>
                    {cleanup?.log.map((l) => (
                        <div className="opLine" key={l.at}>
                            <b>{stamp(l.at)}</b>
                            {l.removed} mục · Giảm {bytes(l.delta)}
                        </div>
                    ))}
                </Modal>
            )}
        </>
    )
}
