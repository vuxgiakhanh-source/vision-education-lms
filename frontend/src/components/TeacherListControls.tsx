import { Download, Search, type LucideIcon } from 'lucide-react'
import s from './TeacherListControls.module.css'

export function TeacherListBanner({ icon: Icon, title }: { icon: LucideIcon; title: string }) {
    return <header className={s.banner}>
        <Icon size={36} className="rounded-xl bg-white/15 p-1.5" aria-hidden />
        <h1>{title}</h1>
    </header>
}

export function TeacherListSearch({ label, placeholder, value, change, className }: {
    label: string
    placeholder: string
    value: string
    change: (query: string) => void
    className?: string
}) {
    return <label className={className}>
        <Search size={18} aria-hidden />
        <input type="search" aria-label={label} placeholder={placeholder} value={value}
            onChange={e => change(e.target.value)} />
    </label>
}

export function TeacherExcelButton({ busy, disabled, onClick }: {
    busy: boolean
    disabled: boolean
    onClick: () => void
}) {
    return <button type="button" className={s.primary} disabled={busy || disabled} onClick={onClick}>
        <Download size={17} aria-hidden />
        {busy ? 'Đang xuất…' : 'Xuất Excel'}
    </button>
}
