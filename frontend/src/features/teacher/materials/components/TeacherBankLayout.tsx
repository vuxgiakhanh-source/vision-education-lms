import { useEffect, useRef, type ReactNode } from 'react'
import { ChevronDown, Search, X, type LucideIcon } from 'lucide-react'
import b from './TeacherBank.module.css'

export function TeacherBankSearch({
    query,
    change,
    placeholder,
}: {
    query: string
    change: (text: string) => void
    placeholder: string
}) {
    return (
        <label className={b.search}>
            <Search />
            <input
                type="search"
                aria-label={placeholder}
                placeholder={placeholder}
                value={query}
                onChange={(e) => change(e.target.value)}
            />
        </label>
    )
}

export function TeacherBankFilter({
    icon: Icon,
    label,
    value,
    options,
    change,
}: {
    icon: LucideIcon
    label: string
    value: string
    options: string[]
    change: (v: string) => void
}) {
    return (
        <label className={b.filter}>
            <Icon />
            <select aria-label={label} value={value} title={value || label} onChange={(e) => change(e.target.value)}>
                <option value="">{label}</option>
                {options.map((o) => (
                    <option key={o} value={o}>
                        {/^1[012]$/.test(o) ? 'Khối ' + o : o}
                    </option>
                ))}
            </select>
            <ChevronDown aria-hidden="true" className={b.filterChevron} />
        </label>
    )
}

export function TeacherBankDialog({
    title,
    close,
    children,
    busy = false,
    wide = false,
}: {
    title: string
    close: () => void
    children: ReactNode
    busy?: boolean
    wide?: boolean
}) {
    const ref = useRef<HTMLDialogElement>(null)
    useEffect(() => {
        const d = ref.current!
        d.showModal()
        return () => d.close()
    }, [])
    return (
        <dialog
            ref={ref}
            className={wide ? b.dialog + ' ' + b.wideDialog : b.dialog}
            aria-label={title}
            onCancel={(e) => {
                e.preventDefault()
                if (!busy) close()
            }}
        >
            <header>
                <h2>{title}</h2>
                <button type="button" disabled={busy} onClick={close} aria-label="Đóng">
                    <X />
                </button>
            </header>
            <div>{children}</div>
        </dialog>
    )
}
