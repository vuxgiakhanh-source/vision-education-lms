import { useState } from 'react'
import {
    Activity,
    Bell,
    Cpu,
    Database,
    HardDrive,
    MemoryStick,
    Network,
    Monitor as Screen,
    RefreshCw,
    Radio,
    Server,
    Timer,
    TrendingUp,
    X,
} from 'lucide-react'
import { useMonitor } from '../services/useMonitor'
import { Chart, date, Load, num, Period, Ring, Stat, Title } from '../components/Widgets'
import { Alerts } from './Overview'

const value = (n: number | null | undefined, unit = '') => (n == null ? '—' : num(n) + unit)
const metrics = {
    cpu: ['CPU', '%', 'Tỷ lệ thời gian CPU bận trên máy chủ Linux.'],
    memory: ['RAM', '%', 'Phần bộ nhớ máy chủ đang dùng, tính từ lượng RAM còn khả dụng.'],
    disk: ['Ổ đĩa', '%', 'Phân vùng chứa tệp đề thi, dùng chung với hệ điều hành và cơ sở dữ liệu trên VPS.'],
    requests: [
        'Yêu cầu/giây',
        ' yêu cầu/s',
        'Số yêu cầu API trung bình mỗi giây trong 5 giây gần nhất trên các worker, không tính luồng SSE.',
    ],
    latency: ['API P95', ' ms', 'Trong 5 giây gần nhất, 95% yêu cầu API bắt đầu nhận phản hồi trong thời gian này hoặc nhanh hơn. Dấu — nghĩa là chưa có yêu cầu.'],
    streams: ['Kết nối SSE', ' kết nối', 'Tổng số luồng SSE mở trên các worker. Một người có thể mở nhiều luồng.'],
} as const
type Metric = keyof typeof metrics
const periods = { 15: '15 phút', 60: '1 giờ', 1440: '24 giờ' }

export function Monitor({ refresh }: { refresh: number }) {
    const [minutes, setMinutes] = useState('60')
    const [detail, setDetail] = useState<Metric | null>(null)
    const [requests, setRequests] = useState(false)
    const stream = useMonitor(minutes, refresh)
    if (!stream?.data) return <Load error={stream?.error} />
    const result = stream.data
    const d = result.data
    const gib = (n: number) => num(Math.round(n / 2 ** 30 * 10) / 10)
    const memory = d.memory_total && d.memory_used != null
        ? `${gib(d.memory_used)} / ${gib(d.memory_total)} GiB`
        : 'Chưa có dung lượng'
    const metric = detail ?? (requests ? 'requests' : 'latency')
    const [label, unit, explanation] = metrics[metric]
    const action = (key: Metric) => ({
        pressed: detail === key,
        select: () => setDetail(detail === key ? null : key),
    })
    const points: [string, number][] = []
    const times: number[] = []
    for (const s of result.samples) {
        const n = s[metric]
        if (n != null && Number.isFinite(Date.parse(s.at))) {
            points.push([s.at.slice(11, 19), n])
            times.push(Date.parse(s.at))
        }
    }
    const trend = (key: Metric) =>
        (stream.recent.length > 1 ? stream.recent : result.samples)
            .slice(-20)
            .flatMap((s) => (s[key] === null ? [] : [s[key]]))
    const services = [
        { name: 'Backend', Icon: Server, info: d.workers + ' worker', note: 'Lỗi 5xx', value: value(d.errors, '%') },
        { name: 'Frontend', Icon: Screen, info: 'Trình duyệt', note: 'Giao diện', value: 'Đã tải' },
        { name: 'MySQL', Icon: Database, info: value(d.db_ms, ' ms'), note: 'Kết nối', value: value(d.connections) },
        { name: 'Nginx', Icon: Network, info: 'Chưa có', note: 'Đầu đo', value: '—', state: 'Chờ mẫu' },
        {
            name: 'Sweeper',
            Icon: RefreshCw,
            info: d.sweeperAt ? date(d.sweeperAt).slice(0, 5) : '—',
            note: 'Quá hạn',
            value: d.overdue + ' bài',
            state: !d.sweeperAt ? 'Chờ mẫu' : d.sweeper ? undefined : 'Kiểm tra',
        },
    ]
    return (
        <>
            <div className="monitorStatus">
                <span role="status" className={'chip ' + (stream.live ? 'green' : 'orange')}>
                    {stream.error || (stream.live ? 'SSE trực tiếp' : 'Đang kết nối SSE…')}
                </span>
                <span>{d.at ? 'Mẫu lúc ' + d.at.slice(11, 19) : 'Chờ mẫu'}</span>
            </div>
            <div className="stats">
                <Stat
                    action={action('cpu')}
                    trend={trend('cpu')}
                    icon={Cpu}
                    title="CPU"
                    value={value(d.cpu, '%')}
                    note={d.vcpus ? d.vcpus + ' vCPU' : 'Chưa rõ số vCPU'}
                />
                <Stat
                    action={action('memory')}
                    trend={trend('memory')}
                    icon={MemoryStick}
                    title="RAM"
                    value={value(d.memory, '%')}
                    note={memory}
                    color="purple"
                />
                <Stat
                    action={action('disk')}
                    trend={trend('disk')}
                    icon={HardDrive}
                    title="Ổ đĩa"
                    value={value(d.disk, '%')}
                    note={'Trống ' + num(Math.round((d.capacity - d.used) / 1e9)) + ' GB'}
                    color="orange"
                />
                <Stat
                    action={action('requests')}
                    trend={trend('requests')}
                    icon={TrendingUp}
                    title="Yêu cầu/giây"
                    value={value(d.requests)}
                    note="Không tính SSE"
                />
                <Stat
                    action={action('latency')}
                    trend={trend('latency')}
                    icon={Timer}
                    title="API P95"
                    value={value(d.latency, ' ms')}
                    note="Đến đầu phản hồi"
                    color="green"
                />
                <Stat
                    action={action('streams')}
                    trend={trend('streams')}
                    icon={Radio}
                    title="Kết nối SSE"
                    value={value(d.streams)}
                    note="Trên các worker"
                />
            </div>
            <div className="grid2">
                <section className="box">
                    <Title icon={Activity} extra={<Period selected={stream.minutes} onChange={setMinutes} values={periods} />}>
                        {detail ? label + ' theo thời gian' : 'Hiệu năng theo thời gian'}
                    </Title>
                    {detail ? (
                        <div className="metricDetail" aria-live="polite">
                            <div className="line">
                                <span>
                                    Hiện tại <b>{value(d[metric], unit)}</b>
                                </span>
                                <span>
                                    Cao nhất trong mẫu hiển thị{' '}
                                    <b>{points.length ? value(Math.max(...points.map((p) => p[1])), unit) : '—'}</b>
                                </span>
                                <button type="button" onClick={() => setDetail(null)} aria-label="Đóng chi tiết chỉ số">
                                    <X size={18} />
                                </button>
                            </div>
                            <p>
                                {metric === 'cpu' && d.vcpus ? <b>Máy chủ có {d.vcpus} vCPU. </b> : null}
                                {metric === 'memory' && d.memory_total && d.memory_used != null
                                    ? <b>Đã dùng {memory} · Khả dụng {gib(d.memory_total - d.memory_used)} GiB. </b>
                                    : null}
                                {explanation}
                            </p>
                            <small>
                                Mẫu hệ thống lúc {d.at ? d.at.slice(11, 19) + ' · ' + date(d.at).slice(-10) : '—'} ·
                                {stream.live ? 'Trực tiếp · khoảng 1 giây/mẫu' : 'Đang chờ dữ liệu trực tiếp'}
                            </small>
                        </div>
                    ) : (
                        <Period
                            selected={requests ? 'r' : 'l'}
                            onChange={(v) => setRequests(v === 'r')}
                            values={{ l: 'P95 (ms)', r: 'Yêu cầu/giây' }}
                        />
                    )}
                    <Chart key={metric + stream.minutes} times={times} points={points} unit={unit.trim()} />
                </section>
                <section className="box">
                    <Title icon={Server}>Dịch vụ</Title>
                    <div className="services">
                        {services.map(({ name, Icon, info, note, value, state }) => (
                            <div className="box" key={name}>
                                <b>
                                    <Icon size={18} />
                                    {name}
                                </b>
                                <span className={'chip ' + (state ? 'orange' : 'green')}>{state || 'Đang chạy'}</span>
                                <small>
                                    {name === 'Sweeper' ? 'Lần chạy' : name === 'MySQL' ? 'Độ trễ' : 'Thông tin'}
                                </small>
                                <strong>{info}</strong>
                                <small>{note}</small>
                                <b>{value}</b>
                            </div>
                        ))}
                    </div>
                </section>
            </div>
            <div className="grid3">
                <section className="box">
                    <Title icon={HardDrive}>Lưu trữ và sao lưu</Title>
                    <Ring
                        label="MB"
                        items={[
                            ['Tài liệu', d.storage[0] / 1e6],
                            ['Đề thi', d.storage[1] / 1e6],
                        ]}
                    />
                    <p className="line">
                        Đã dùng / tổng phân vùng<b>{num(d.used / 1e9)} / {num(d.capacity / 1e9)} GB</b>
                    </p>
                    <p className="line">Còn trống<b>{num((d.capacity - d.used) / 1e9)} GB</b></p>
                    <small>Sao lưu ngoài VPS · chưa nhận báo cáo</small>
                </section>
                <section id="alerts" className="box">
                    <Title icon={Bell}>Cảnh báo hệ thống</Title>
                    <Alerts items={result.alerts} />
                </section>
                <div className="connections">
                    <section className="box">
                        <Title icon={Database}>Kết nối MySQL</Title>
                        <div className="line">
                            Truy vấn kiểm tra<b>{value(d.db_ms, ' ms')}</b>
                        </div>
                        <div className="line">
                            Đang mở / giới hạn
                            <b>
                                {value(d.connections)} / {value(d.limit)}
                            </b>
                        </div>
                    </section>
                    <section className="box">
                        <Title icon={Network}>Kết nối realtime</Title>
                        <div className="line">
                            Luồng SSE đang mở<b>{value(d.streams)}</b>
                        </div>
                        <small>Một người dùng có thể mở nhiều kết nối.</small>
                    </section>
                </div>
            </div>
            {result.history.length > 0 && (
                <section className="box">
                    <Title icon={Bell}>Lịch sử cảnh báo trong khoảng đã chọn</Title>
                    <Alerts history items={result.history} />
                </section>
            )}
        </>
    )
}
