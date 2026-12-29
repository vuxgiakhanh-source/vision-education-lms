'use client'

import { RetryButton } from '../../RetryButton'
import { staffFont } from '../staffFont'
import { StaffBrand, staffNavItem } from '../StaffBrand'
import { useDevicePush } from '../PushToggle'
import Link from 'next/link'
import { useRouter, usePathname } from 'next/navigation'
import { AdminContext, CacheContext, ScreenCache } from '../../../features/admin/services/workspace'
import { useState, useSyncExternalStore, type ReactNode } from 'react'
import {
    Archive,
    Bell,
    Radio,
    DatabaseBackup,
    Layers,
    ChevronDown,
    ClipboardList,
    House,
    Menu,
    MonitorCog,
    ShieldCheck,
    RefreshCw,
    Search,
    Settings,
    Users,
    X,
} from 'lucide-react'
import { useLiveRevision } from '../../../lib/useLiveRevision'
import { useAuthProfile } from '../../../features/auth/guards/AuthGuard'
import { signOut } from '../../../features/auth/session/accessToken'
import { names, sections, type Access } from '../../../features/admin/types/admin'
import { useRead } from '../../../features/admin/services/admin'
import { Load } from '../../../features/admin/components/Widgets'
const pages = {
    security: [ShieldCheck, 'Bảo mật', 'Theo dõi đăng nhập, thao tác bị từ chối và thay đổi phân quyền.'],
    overview: [House, 'Tổng quan', ''],
    online: [Radio, 'Người dùng trực tuyến', 'Theo dõi hoạt động, thiết bị và tín hiệu kết nối của từng tài khoản.'],
    operations: [DatabaseBackup, 'Sao lưu & vận hành', 'Quản lý dữ liệu, phiên bản triển khai và tình trạng lưu trữ.'],
    accounts: [Users, 'Quản lý tài khoản', 'Tạo, phân quyền, khóa tài khoản, thu hồi phiên hoạt động.'],
    monitor: [
        MonitorCog,
        'Giám sát hệ thống',
        'Theo dõi tình trạng hạ tầng, hiệu năng và mức độ ổn định của các dịch vụ.',
    ],
    journal: [ClipboardList, 'Nhật ký hoạt động', 'Tra cứu thao tác và đối chiếu các thay đổi trên hệ thống.'],
    settings: [
        Settings,
        'Cài đặt hệ thống',
        'Cấu hình và quản lý các thiết lập chung cho toàn bộ nền tảng Vision Education.',
    ],
    archive: [Archive, 'Lưu trữ', 'Tra cứu lớp đã kết thúc và hồ sơ học sinh.'],
} as const

// Quy tắc chung cho mọi phần tử trong khu quản trị (kể cả trang Lưu trữ và hộp thoại dùng chung hiển thị bên trong).
const generic =
    '[:where(&)_:is(section,div,aside,fieldset,label,main,form)]:min-w-0 [:where(&)_:is(button,a,select)]:cursor-pointer ' +
    '[:where(&)_button:disabled]:cursor-default [:where(&)_button:disabled]:opacity-[0.55] ' +
    '[:where(&)_:focus-visible]:[outline:3px_solid_#639cf7] [:where(&)_:focus-visible]:outline-offset-[2px] [:where(&)_svg]:flex-none ' +
    '[:where(&)_h1]:text-[length:clamp(23px,1.9vw,32px)] [:where(&)_h1]:font-[800] [:where(&)_h1]:tracking-[-0.055em] [:where(&)_h1]:leading-[1.22] ' +
    '[:where(&)_h2]:flex [:where(&)_h2]:items-center [:where(&)_h2]:gap-[9px] [:where(&)_h2]:text-[length:clamp(16px,1.13vw,20px)] [:where(&)_h2]:font-[800] [:where(&)_h2]:tracking-[-0.04em] ' +
    '[:where(&)_h2_svg]:text-[color:var(--blue)] [:where(&)_h3]:text-[15px] [:where(&)_h3]:font-[750] [:where(&)_h3]:[margin:10px_0] ' +
    '[:where(&)_small]:block [:where(&)_small]:text-[color:var(--muted)] [:where(&)_small]:text-[12px] [:where(&)_small]:font-[500] [:where(&)_small]:mt-[3px] ' +
    '[:where(&)_table]:w-full [:where(&)_table]:text-[13px] [:where(&)_table]:text-left [:where(&)_table]:whitespace-nowrap ' +
    '[:where(&)_th]:[background:#eff4fc] [:where(&)_th]:text-[#364d70] [:where(&)_th]:font-[650] ' +
    '[:where(&)_:is(td,th)]:[padding:6px_9px] [:where(&)_:is(td,th)]:[border-bottom:1px_solid_#e4ebf6] ' +
    '[:where(&)_td:nth-child(2)]:whitespace-normal [:where(&)_td:nth-child(2)]:wrap-anywhere [:where(&)_td:nth-child(2)]:min-w-[100px] ' +
    '[:where(&)_tr[aria-selected]]:cursor-pointer [:where(&)_tr[aria-selected]:hover]:[background:#e9f2ff] [:where(&)_tr[aria-selected=true]]:[background:#e9f2ff] ' +
    '[:where(&)_:is(input,textarea,select)]:block [:where(&)_:is(input,textarea,select)]:[background:#fafdff] [:where(&)_:is(input,textarea,select)]:[border:1px_solid_#cbd9ed] ' +
    '[:where(&)_:is(input,textarea,select)]:rounded-[10px] [:where(&)_:is(input,textarea,select)]:[padding:9px_11px] [:where(&)_:is(input,textarea,select)]:text-[13px] ' +
    '[:where(&)_:is(input,textarea,select)]:text-[#183253] [:where(&)_:is(input,textarea,select)]:min-w-0 [:where(&)_:is(input,textarea,select)]:max-w-full ' +
    '[:where(&)_:is(input,textarea,select)]:w-full [:where(&)_:is(input,textarea,select)]:min-h-[40px] max-[720.98px]:[:where(&)_:is(input,textarea,select)]:text-[16px] ' +
    '[:where(&)_label]:grid [:where(&)_label]:text-[13px] [:where(&)_label]:font-[650] [:where(&)_label]:gap-[5px] ' +
    '[:where(&)_input[type=checkbox]]:appearance-auto [:where(&)_input[type=checkbox]]:w-[18px] [:where(&)_input[type=checkbox]]:h-[18px] ' +
    '[:where(&)_input[type=checkbox]]:min-h-[18px] [:where(&)_input[type=checkbox]]:accent-[#1866eb] [:where(&)_input[type=checkbox]]:flex-none ' +
    '[:where(&)_button:hover:not(:disabled)]:[filter:brightness(0.96)]'
const root =
    'admin group/admin [--ink:#07122e] [--blue:#005eff] [--muted:#30405e] [--line:#dae4f3] [--gap:14px] [--sidebar:220px] ' +
    'min-[1800px]:[--sidebar:248px] min-h-[100dvh] text-[color:var(--ink)] text-[14px] tracking-[-0.024em] leading-[1.45] ' +
    '[background:radial-gradient(ellipse_at_70%_82%,#e5eeff,transparent_66%),linear-gradient(123deg,#f5f7ff,#f9faff_56%,#f2f6ff)] ' +
    generic
const art = {
    security: '[--art:url(./assets/images/admin-monitor.webp)]',
    overview: '[--art:url(./assets/images/admin-overview.webp)]',
    online: '[--art:url(./assets/images/admin-accounts.webp)]',
    accounts: '[--art:url(./assets/images/admin-accounts.webp)]',
    monitor: '[--art:url(./assets/images/admin-monitor.webp)]',
    operations: '[--art:url(./assets/images/admin-monitor.webp)]',
    journal: '[--art:url(./assets/images/admin-journal.webp)]',
    settings: '[--art:url(./assets/images/admin-settings.webp)]',
    archive: '',
}
const banner =
    "relative isolate m-0 flex items-center overflow-hidden rounded-[20px] text-[#ffffff] [background:linear-gradient(108deg,#082f61,#2056a1_53%,#64aeff)] " +
    'min-[721px]:min-h-[120px] min-[721px]:max-[1260.98px]:gap-[14px] min-[721px]:max-[1260.98px]:[padding:14px_39%_14px_18px] min-[1261px]:gap-[22px] ' +
    'max-[720.98px]:gap-[9px] max-[720.98px]:min-h-[98px] max-[720.98px]:[padding:15px_20%_15px_13px] ' +
    "after:absolute after:z-[-1] after:rounded-none after:content-[''] after:[inset:0_0_0_auto] after:[background:var(--art)_right_center/100%_100%_no-repeat] " +
    'max-[720.98px]:after:[background-position:70%_center] max-[720.98px]:after:[background-size:auto_100%] max-[720.98px]:after:opacity-[0.7] max-[720.98px]:after:w-[165px] '
const bannerMask =
    'max-[720.98px]:after:[mask-image:linear-gradient(90deg,transparent_30%,black_100%)] min-[721px]:after:[mask-image:linear-gradient(90deg,transparent,black_28%)]'
const bannerScreen: Record<string, string> = {
    default: 'min-[1261px]:[padding:16px_38%_16px_33px] min-[721px]:after:w-[min(60%,726px)] ' + bannerMask,
    monitor:
        'min-[1261px]:[padding:16px_38%_16px_33px] min-[721px]:after:w-[min(60%,726px)] after:[mask-image:linear-gradient(90deg,transparent_23%,black_33%)]',
    journal: 'min-[1261px]:[padding:15px_29%_15px_25px] min-[721px]:after:w-[min(34%,215px)] ' + bannerMask,
    operations:
        'min-[1261px]:[padding:16px_38%_16px_33px] min-[721px]:after:w-[min(60%,726px)] max-[720.98px]:after:[mask-image:linear-gradient(90deg,transparent_30%,black_100%)] ' +
        'min-[721px]:max-[767.98px]:after:[mask-image:linear-gradient(90deg,transparent,black_28%)] min-[768px]:after:[mask-image:linear-gradient(90deg,transparent_23%,black_35%)]',
}
const avatar =
    'grid h-[41px] w-[41px] flex-none place-items-center rounded-[50%] text-[16px] font-[800] text-[#1050c5] [background:linear-gradient(135deg,#e6f2ff,#d1e2ff)]'
const iconButton = 'rounded-[50%] hover:[background:#d9e9ff]'
const bannerIcon = 'h-[41px] w-[41px] [stroke-width:1.75px]'
const secondary =
    'inline-flex min-h-[40px] items-center justify-center gap-[7px] rounded-[10px] [border:1px_solid_#bdd5fe] [background:#f5faff] [padding:9px_13px] text-[13px] font-[700] text-[#1255cc]'

export function AdminDashboardLayout({ children }: { children: ReactNode }) {
    const profile = useAuthProfile()!
    return <Workspace key={profile.id + ':' + profile.role}>{children}</Workspace>
}

const mobileQuery = '(max-width: 720px)'

function subscribeMobile(onChange: () => void) {
    const media = window.matchMedia(mobileQuery)
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
}

function Workspace({ children }: { children: ReactNode }) {
    const key = usePathname().split('/')[2] || 'overview'
    const section = sections.find((s) => s === key) ?? 'overview'
    const profile = useAuthProfile()!
    const router = useRouter()
    const mobile = useSyncExternalStore(subscribeMobile, () => window.matchMedia(mobileQuery).matches, () => false)
    const [menu, setMenu] = useState(false)
    const [refresh, setRefresh] = useState(0)
    const revision = useLiveRevision(true, 'admin_access')
    const { data: access, error } = useRead<Access>('/admin/access', refresh + revision, true)
    if (!access)
        return (
            <main className={root + ' p-6'}>
                <Load error={error} />
                {error && (
                    <>
                        <RetryButton onClick={() => setRefresh((v) => v + 1)} />
                        <Link href="/">Về Trang chủ</Link>
                    </>
                )}
            </main>
        )
    const [Icon, title, subtitle] = pages[section]
    const dashboard = section === 'overview'
    const journal = section === 'journal'
    return (
        <div className={[staffFont, root, art[section]].join(' ')} data-screen={section}>
            {menu && (
                <button
                    className="[background:#0e24476b] max-[1020.98px]:fixed max-[1020.98px]:inset-0 max-[1020.98px]:z-[14]"
                    aria-label="Đóng menu"
                    onClick={() => setMenu(false)}
                />
            )}
            <aside
                className={
                    'fixed z-[15] w-[var(--sidebar)] overflow-auto [inset:0_auto_0_0] [border-right:1px_solid_#dbe5f2] [background:#f0f5fc] [padding:0_16px] text-[#173b65] ' +
                    '[&_[data-teacher-brand]]:pb-[6px] [&_[data-teacher-brand]]:wrap-anywhere ' +
                    // Màn hình phóng 125% trên máy tính: thu thanh bên còn 90%.
                    '[@media(min-width:64rem)_and_(min-resolution:1.24dppx)_and_(max-resolution:1.26dppx)]:[zoom:0.9] ' +
                    (menu ? 'max-[1020.98px]:block' : 'max-[1020.98px]:hidden')
                }
            >
                <StaffBrand href="/admin" name={access.name} onNavigate={() => setMenu(false)} />
                <nav
                    aria-label="Quản trị"
                    className="grid gap-[6px] [&_a]:h-auto [&_a]:gap-[12px] [&_a]:[padding:10px_4px_10px_14px] [&_a]:leading-[1.5] [&_a:hover:not([aria-current])]:[background:#e6eef9] [&_a_svg]:text-[#4b6c92] [&_a[aria-current]]:[background:#e0ecfc] [&_a[aria-current]]:font-[700] [&_a[aria-current]]:text-[#10457e] [&_a[aria-current]]:[box-shadow:inset_3px_0_#3972b7] [&_a[aria-current]_svg]:text-inherit"
                >
                    {sections.map((s) => {
                        if (s === 'security' && !access.root) return null
                        const [Item, label] = pages[s]
                        return (
                            <Link
                                key={s}
                                className={staffNavItem}
                                prefetch={true}
                                href={s === 'overview' ? '/admin' : '/admin/' + s}
                                onClick={() => setMenu(false)}
                                aria-current={s === section ? 'page' : undefined}
                            >
                                <Item size={19} strokeWidth={1.8} aria-hidden="true" />
                                {s === 'accounts' ? 'Tài khoản' : label}
                            </Link>
                        )
                    })}
                </nav>
            </aside>
            <main
                className={
                    'grid max-w-[1980px] grid-cols-[minmax(0,1fr)] gap-[var(--gap)] min-[1021px]:ml-[var(--sidebar)] max-[1020.98px]:m-0 ' +
                    'min-[721px]:[padding:0_clamp(14px,1.44vw,32px)_32px] max-[720.98px]:[padding:0_12px_24px] ' +
                    '[@media(min-width:64rem)_and_(min-resolution:1.24dppx)_and_(max-resolution:1.26dppx)]:ml-[calc(var(--sidebar)*.9)]!' +
                    (journal ? ' min-[1261px]:grid-cols-[minmax(0,1.09fr)_minmax(0,1fr)]' : '')
                }
            >
                <header
                    className={
                        'flex min-h-[56px] items-center min-[721px]:gap-[22px] max-[720.98px]:[gap:clamp(4px,10vw_-_28px,10px)]' +
                        (journal ? ' min-[1261px]:col-span-full' : '')
                    }
                >
                    <button
                        aria-label="Mở menu"
                        className="max-[1020.98px]:block min-[1021px]:hidden"
                        aria-expanded={menu}
                        onClick={() => setMenu(!menu)}
                    >
                        {menu ? <X /> : <Menu />}
                    </button>
                    {access.accounts ? (
                        <form
                            role="search"
                            className="flex items-center rounded-[24px] [border:1px_solid_#d6e0f1] [background:#ffffffc7] [box-shadow:0_2px_9px_#204a9208] focus-within:[outline:2px_solid_#619bfb] min-[721px]:w-[min(52%,630px)] min-[721px]:gap-[12px] min-[721px]:[padding:0_16px] max-[720.98px]:w-auto max-[720.98px]:flex-1 max-[720.98px]:gap-[5px] max-[720.98px]:[padding:0_10px]"
                            onSubmit={(e) => {
                                e.preventDefault()
                                const q = String(new FormData(e.currentTarget).get('q') || '').trim()
                                router.push('/admin/accounts?q=' + encodeURIComponent(q))
                            }}
                        >
                            <Search size={19} />
                            <input
                                className="min-h-[42px]! p-0! [background:none]! [border:none]! [box-shadow:none] focus:[outline:0]! max-[720.98px]:placeholder:text-[14px]"
                                aria-label="Tìm kiếm tài khoản, lớp học, mã học sinh"
                                name="q"
                                placeholder={mobile ? 'Tìm tài khoản, lớp…' : 'Tìm tài khoản, lớp học, mã học sinh…'}
                            />
                        </form>
                    ) : (
                        <b>{access.name}</b>
                    )}
                    <div className="flex-1 max-[720.98px]:hidden" />
                    {section !== 'settings' && (
                        <button
                            className={iconButton + ' ml-auto p-[11px] text-[color:var(--blue)] max-[720.98px]:hidden'}
                            title="Tải lại"
                            aria-label="Tải lại"
                            onClick={() => setRefresh((v) => v + 1)}
                        >
                            <RefreshCw size={17} />
                        </button>
                    )}
                    {access.root && (
                        <Link className={iconButton + ' grid h-[44px] [flex:0_0_44px] place-items-center'} href="/admin/monitor#alerts" aria-label="Cảnh báo hệ thống">
                            <Bell size={23} />
                        </Link>
                    )}
                    <button popoverTarget="admin-profile" aria-label="Menu tài khoản" className="flex items-center gap-[12px]">
                        <span className={avatar}>{access.root ? 'AD' : profile.full_name.trim()[0]}</span>
                        <b className="text-left text-[16px] max-[720.98px]:hidden">
                            {access.root ? 'Admin' : profile.full_name}
                            <small className="m-0! text-[13px]!">{access.root ? 'Quản trị hệ thống' : names[profile.role]}</small>
                        </b>
                        <ChevronDown size={15} className="max-[720.98px]:hidden" />
                    </button>
                    <div
                        popover="auto"
                        id="admin-profile"
                        className="rounded-[17px] [border:1px_solid_#dfe8f5] [background:linear-gradient(135deg,#fff,#fbfcff)] [box-shadow:0_4px_10px_#294a9110,0_1px_2px_#243b6a12] min-[721px]:[padding:11px_17px] max-[720.98px]:p-[13px] [&:popover-open]:fixed [&:popover-open]:m-0 [&:popover-open]:grid [&:popover-open]:min-w-[210px]! [&:popover-open]:gap-[14px] [&:popover-open]:[inset:62px_22px_auto_auto]"
                    >
                        <strong>{profile.full_name}</strong>
                        <Link href="/change-password" className="text-[color:var(--blue)] hover:underline">
                            Đổi mật khẩu
                        </Link>
                        <button
                            onClick={async () => {
                                await signOut()
                                router.replace('/login')
                            }}
                        >
                            Đăng xuất
                        </button>
                    </div>
                </header>
                {error && (
                    <div
                        className={
                            'sticky top-[8px] z-[3] flex flex-wrap items-center justify-between gap-[8px] rounded-[10px] [background:#e1eeff] p-[12px]' +
                            (journal ? ' min-[1261px]:col-span-full' : '')
                        }
                        role="status"
                    >
                        Chưa cập nhật được quyền truy cập. Bản nháp vẫn được giữ trong tab này.
                        <button className={secondary} onClick={() => setRefresh((v) => v + 1)}>
                            Thử lại
                        </button>
                    </div>
                )}
                <section className={banner + bannerScreen[section in bannerScreen ? section : 'default']}>
                    <span className="grid h-[75px] w-[77px] flex-none place-items-center rounded-[17px] text-[16px] font-[800] text-[#ffffff] [background:linear-gradient(150deg,#4197ea,#1863be_52%,#174887)] [box-shadow:inset_0_1px_3px_#a6dfffaa,0_5px_10px_#001a4a66] max-[1450.98px]:h-[60px] max-[1450.98px]:w-[60px] max-[720.98px]:hidden">
                        {dashboard ? <Layers className={bannerIcon} /> : <Icon className={bannerIcon} />}
                    </span>
                    <div>
                        <h1
                            className={
                                'max-[720.98px]:text-[21px]! tracking-[-0.045em]! leading-[1.12]! ' +
                                (journal
                                    ? 'min-[721px]:text-[length:clamp(24px,2vw,34px)]!'
                                    : 'min-[721px]:text-[length:clamp(28px,2.2vw,38px)]!')
                            }
                        >
                            {title}
                        </h1>
                        {subtitle && <p
                            className={
                                'mt-[8px] block text-[#ffffff] font-[500] leading-[1.24] max-[720.98px]:text-[12px] ' +
                                (journal ? 'min-[721px]:text-[14px]' : 'min-[721px]:max-[1260.98px]:text-[14px] min-[1261px]:text-[16px]')
                            }
                        >
                            {subtitle}
                        </p>}
                    </div>
                </section>
                <Authorized access={access} refresh={refresh}>
                    {children}
                </Authorized>
            </main>
        </div>
    )
}

function Authorized({ access, refresh, children }: { access: Access; refresh: number; children: ReactNode }) {
    const [cache] = useState(() => new ScreenCache())
    const profile = useAuthProfile()
    const push = useDevicePush(access.root ? profile?.id : undefined)
    return (
        <AdminContext.Provider value={{ access, refresh, push }}>
            <CacheContext.Provider value={cache}>{children}</CacheContext.Provider>
        </AdminContext.Provider>
    )
}
