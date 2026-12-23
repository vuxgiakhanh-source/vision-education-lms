'use client'

import { useTeacherAccess } from './TeacherAccess'
import { StaffBrand, staffNavItem } from '../StaffBrand'
import Link from 'next/link'
import { useAuthProfile } from '../../../features/auth/guards/AuthGuard'
import { usePathname } from 'next/navigation'
import { Calculator, CalendarDays, ClipboardList, Wallet, FileText, House, MonitorCheck, Users } from 'lucide-react'


const teacherNavigation = [
    { label: 'Trang chủ', icon: House, href: '/teacher-dashboard' },
    { label: 'Lịch dạy', icon: CalendarDays, href: '/teacher-schedule' },
    { label: 'Lớp học', icon: Calculator, href: '/teacher-classes' },
    { label: 'Học sinh', icon: Users, href: '/teacher-students' },
    { label: 'Phòng thi ảo', icon: MonitorCheck, href: '/teacher-exams' },
    { label: 'Tài liệu', icon: FileText, href: '/teacher-materials' },
    { label: 'Tài chính', icon: Wallet, href: '/teacher-finance' },
    { label: 'Nhật ký của tôi', icon: ClipboardList, href: '/teacher-journal' },
]

export function TeacherSidebar({ onNavigate }: { onNavigate?: () => void }) {
    const pathname = usePathname()
    const role = useAuthProfile()?.role
    const access = useTeacherAccess()
    const canViewFinance = role === 'teacher'

    return (
        <aside className="flex h-full flex-col border-r border-[#dbe5f2] bg-[#f0f5fc] px-4 text-[#173b65]">
            <StaffBrand href="/teacher-dashboard" onNavigate={onNavigate} />
            <nav aria-label="Menu giáo viên" className="grid gap-[6px]">
                {teacherNavigation.map(({ label, icon: Icon, href }) => {
                    if (href === '/teacher-journal' && !access?.journal) return null
                    if (href === '/teacher-finance' && !canViewFinance) return null
                    const row = (
                        <>
                            <Icon size={18} strokeWidth={1.8} aria-hidden="true" />
                            <span>{role === 'teaching_assistant' && href === '/teacher-schedule' ? 'Lịch làm việc' : label}</span>
                        </>
                    )
                    const itemClass = staffNavItem

                    const isActive = href && (href === pathname || pathname.startsWith(href + '/'))
                    return href ? (
                        <Link key={label} href={href} aria-current={isActive ? 'page' : undefined} onClick={onNavigate} className={`${itemClass} ${isActive ? 'border-l-[3px] border-[#377bbd] bg-[#dfeaf9] pl-[11px] font-bold text-[#10457e]' : 'hover:bg-[#e6eef9]'}`}>
                            {row}
                        </Link>
                    ) : (
                        <span key={label} className={itemClass} aria-disabled="true">{row}</span>
                    )
                })}
            </nav>
        </aside>
    )
}

