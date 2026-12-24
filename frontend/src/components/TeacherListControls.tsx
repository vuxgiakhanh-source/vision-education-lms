import { Download, Search, type LucideIcon } from 'lucide-react'

export function TeacherListBanner({ icon: Icon, title }: { icon: LucideIcon; title: string }) {
    return <header className="flex min-h-[4rem] items-center gap-[.65rem] rounded-[1.35rem] px-4 pt-[.85rem] pb-[.65rem] text-white
        bg-[linear-gradient(151deg,transparent_43%,#3e84c130_43.2%,transparent_74%),linear-gradient(100deg,#12294b,#1b3e6d_58%,#24558d)]">
        <Icon className="size-[2rem] rounded-xl bg-[#ffffff1f] p-1.5" aria-hidden />
        <h1 className="text-[21px] leading-[1.3] font-bold tracking-[-.025em] whitespace-nowrap [@media(max-width:639px)]:text-[19px]">{title}</h1>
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
    return <button type="button" disabled={busy || disabled} onClick={onClick}
        className="flex min-h-[2.45rem] items-center justify-center gap-[.65rem] rounded-[.65rem] border-none bg-[#1157b5] px-4 py-0
            text-[.9rem] leading-[1.4] font-[650] whitespace-nowrap text-white hover:bg-[#0c468f]
            [@media(max-width:580px)]:px-[.55rem] [@media(max-width:580px)]:text-[.8rem]">
        <Download size={17} aria-hidden />
        {busy ? 'Đang xuất…' : 'Xuất Excel'}
    </button>
}
