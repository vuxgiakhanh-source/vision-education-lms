'use client'

import { staffFont } from '../staffFont'
import pickerStyles from './teacherPickerClasses'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { TeacherHeader } from './TeacherHeader'
import { TeacherAccess } from './TeacherAccess'
import { TeacherSidebar } from './TeacherSidebar'

const shellClass = [
    staffFont, pickerStyles.picker,
    'min-h-dvh bg-[linear-gradient(155deg,#f4f7fc,#edf2fa)] text-[#101d35] lg:grid',
    'lg:[--teacher-sidebar-width:220px] wide:[--teacher-sidebar-width:248px]',
    'lg:[@media(min-resolution:1.24dppx)_and_(max-resolution:1.26dppx)]:[--chrome-scale:.9]',
    'lg:grid-cols-[calc(var(--teacher-sidebar-width)*var(--chrome-scale,1))_minmax(0,1fr)]',
    'lg:[--teacher-header-gutter:calc(clamp(1rem,1.48vw/var(--chrome-scale,1),1.55rem)_+_.38rem)]',
    'wide:[--teacher-header-gutter:calc(var(--lms-wide-gutter)/var(--chrome-scale,1))]',
].join(' ')

const desktopSidebarClass = [
    'sticky top-0 hidden lg:block [zoom:var(--chrome-scale,1)] h-[calc(100dvh/var(--chrome-scale,1))]',
    '[&_[data-teacher-brand]]:pb-[6px] [&_nav>*]:h-auto [&_nav>*]:py-[10px] [&_nav>*]:leading-[1.5] [&_nav>*]:gap-3',
    '[&_nav>*>svg]:size-[19px] [&_nav>*>svg]:text-[#4b6c92]',
    '[&_nav>[aria-current=page]]:border-l-0 [&_nav>[aria-current=page]]:pl-[14px]',
    '[&_nav>[aria-current=page]]:bg-[#e0ecfc] [&_nav>[aria-current=page]]:text-[#10457e]',
    '[&_nav>[aria-current=page]]:shadow-[inset_3px_0_#3972b7] [&_nav>[aria-current=page]>svg]:text-inherit',
].join(' ')

export function TeacherDashboardLayout({ children }: { children: ReactNode }) {
    const drawer = useRef<HTMLDialogElement>(null)
    const [menuOpen, setMenuOpen] = useState(false)

    useEffect(() => {
        const desktop = window.matchMedia('(min-width: 64rem)')
        const closeOnDesktop = () => {
            if (desktop.matches) drawer.current?.close()
        }
        desktop.addEventListener('change', closeOnDesktop)
        return () => desktop.removeEventListener('change', closeOnDesktop)
    }, [])

    function openMenu() {
        drawer.current?.showModal()
        setMenuOpen(true)
    }

    function closeMenu() {
        drawer.current?.close()
    }

    return (
        <TeacherAccess>
            <div data-teacher-shell className={shellClass}>
                <div data-teacher-sidebar className={desktopSidebarClass}>
                    <TeacherSidebar />
                </div>
                <dialog ref={drawer} id="teacher-mobile-menu" aria-label="Menu giáo viên" onClose={() => setMenuOpen(false)} onClick={event => { if (event.target === event.currentTarget) closeMenu() }} className="fixed top-0 left-0 m-0 h-dvh max-h-none w-64 max-w-[90vw] bg-transparent p-0 overscroll-contain backdrop:overflow-hidden backdrop:overscroll-contain backdrop:bg-slate-900/35 lg:hidden">
                    <button type="button" onClick={closeMenu} aria-label="Đóng menu" className="absolute top-4 right-3 grid size-9 place-items-center rounded-full hover:bg-[#e6eef9]">
                        <X size={19} aria-hidden="true" />
                    </button>
                    <TeacherSidebar onNavigate={closeMenu} />
                </dialog>
                <div data-teacher-content className="min-w-0">
                    <TeacherHeader menuOpen={menuOpen} onOpenMenu={openMenu} />
                    {children}
                </div>
            </div>
        </TeacherAccess>
    )
}
