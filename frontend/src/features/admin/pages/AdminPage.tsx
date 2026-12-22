'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import {
    Bell,
    Layers,
    ChevronDown,
    ClipboardList,
    House,
    Menu,
    MonitorCog,
    RefreshCw,
    Search,
    Settings,
    Users,
    X,
} from 'lucide-react'
import logo from '../../../assets/images/logo.webp'
import { useAuthProfile } from '../../auth/guards/AuthGuard'
import { signOut } from '../../auth/session/accessToken'
import { names, sections, type Access, type Section } from '../types/admin'
import { useRead } from '../services/admin'
import { Load } from '../components/Widgets'
import { Overview } from './Overview'
import { Accounts } from './Accounts'
import { Monitor } from './Monitor'
import { Journal } from './Journal'
import { Configuration } from './Configuration'
import './admin.css'

const pages = {
    overview: [House, 'Tổng quan', 'Giám sát, vận hành và đảm bảo ổn định toàn bộ hệ thống Vision Education.'],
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
} as const

export function AdminPage({ section }: { section: Section }) {
    const profile = useAuthProfile()!
    const router = useRouter()
    const [menu, setMenu] = useState(false)
    const [refresh, setRefresh] = useState(0)
    const { data: access, error } = useRead<Access>(profile.role === 'student' ? null : '/admin/access', refresh, 30000)
    if (profile.role === 'student')
        return (
            <main className="p-6">
                Không có quyền quản trị. <Link href="/student-dashboard">Về Trang chủ</Link>
            </main>
        )
    if (!access)
        return (
            <main className="admin p-6">
                <Load error={error} />
                {error && (
                    <>
                        <button onClick={() => setRefresh((v) => v + 1)}>Thử lại</button>
                        <Link href="/">Về Trang chủ</Link>
                    </>
                )}
            </main>
        )
    const visible = sections.filter(
        (s) =>
            access.root ||
            s === 'overview' ||
            (s === 'accounts' && access.accounts) ||
            (s === 'journal' && access.journal)
    )
    const [Icon, title, subtitle] = pages[section]
    const dashboard = section === 'overview'
    const teacher = profile.role === 'teacher'
    return (
        <div className="admin" data-screen={section}>
            {menu && <button className="veil" aria-label="Đóng menu" onClick={() => setMenu(false)} />}
            <aside className={'side ' + (menu ? 'open' : '')}>
                <Link className="brand" href="/admin" onClick={() => setMenu(false)}>
                    <Image src={logo} alt="" width={56} height={42} priority />
                    <span>
                        {access.name && access.name !== 'Vision Education' ? (
                            access.name
                        ) : (
                            <>
                                <strong>Vision</strong>Education
                            </>
                        )}
                    </span>
                </Link>

                <nav aria-label="Quản trị">
                    {visible.map((s) => {
                        const [Item, label] = pages[s]
                        return (
                            <Link
                                key={s}
                                href={s === 'overview' ? '/admin' : '/admin/' + s}
                                onClick={() => setMenu(false)}
                                aria-current={s === section ? 'page' : undefined}
                            >
                                <Item size={20} />
                                {s === 'accounts' ? 'Tài khoản' : label}
                            </Link>
                        )
                    })}
                </nav>
                {teacher && (
                    <Link className="btn" href="/teacher-dashboard">
                        Về trang giáo viên
                    </Link>
                )}
            </aside>
            <main>
                <header className="top">
                    <button aria-label="Mở menu" className="mobile" aria-expanded={menu} onClick={() => setMenu(!menu)}>
                        {menu ? <X /> : <Menu />}
                    </button>
                    {access.accounts ? (
                        <form
                            role="search"
                            className="search"
                            onSubmit={(e) => {
                                e.preventDefault()
                                const q = String(new FormData(e.currentTarget).get('q') || '').trim()
                                router.push('/admin/accounts?q=' + encodeURIComponent(q))
                            }}
                        >
                            <Search size={19} />
                            <input aria-label="Tìm kiếm" name="q" placeholder="Tìm tài khoản, lớp học, mã học sinh…" />
                        </form>
                    ) : (
                        <b>{access.name}</b>
                    )}
                    <div className="spacer" />
                    {section !== 'settings' && (
                        <button
                            className="reload"
                            title="Tải lại"
                            aria-label="Tải lại"
                            onClick={() => setRefresh((v) => v + 1)}
                        >
                            <RefreshCw size={17} />
                        </button>
                    )}
                    {access.root && (
                        <Link className="bell" href="/admin/monitor#alerts" aria-label="Cảnh báo hệ thống">
                            <Bell size={23} />
                        </Link>
                    )}
                    <button popoverTarget="admin-profile" aria-label="Menu tài khoản" className="user">
                        <span className="avatar">{access.root ? 'AD' : profile.full_name.trim()[0]}</span>
                        <b>
                            {access.root ? 'Admin' : profile.full_name}
                            <small>{access.root ? 'Quản trị hệ thống' : names[profile.role]}</small>
                        </b>
                        <ChevronDown size={15} />
                    </button>
                    <div popover="auto" id="admin-profile" className="box pop">
                        <strong>{profile.full_name}</strong>
                        <Link href="/change-password">Đổi mật khẩu</Link>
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
                <section className="intro banner">
                    <span className="symbol">{dashboard ? <Layers /> : <Icon />}</span>
                    <div>
                        <h1>{dashboard ? 'Bảng điều khiển Admin' : title}</h1>
                        <p>{subtitle}</p>
                    </div>
                </section>
                {!visible.includes(section) ? (
                    <p role="alert" className="box">
                        Bạn chưa được cấp quyền xem mục này.
                    </p>
                ) : dashboard ? (
                    <Overview root={access.root} refresh={refresh} />
                ) : section === 'monitor' ? (
                    <Monitor refresh={refresh} />
                ) : section === 'accounts' ? (
                    <Accounts access={access} refresh={refresh} />
                ) : section === 'journal' ? (
                    <Journal root={access.root} refresh={refresh} />
                ) : (
                    <Configuration />
                )}
            </main>
        </div>
    )
}
