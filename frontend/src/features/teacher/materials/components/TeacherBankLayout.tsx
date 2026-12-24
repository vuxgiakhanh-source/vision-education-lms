import { DialogHead } from '../../../../components/DialogHead'
import { useEffect, useRef, type ReactNode } from 'react'
import { Search, type LucideIcon, FileText } from 'lucide-react'
import b from './teacherBankClasses'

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
        </label>
    )
}

export function TeacherBankDialog({
    title,
    close,
    children,
    busy = false,
    wide = false,
    icon = FileText,
}: {
    title: string
    close: () => void
    children: ReactNode
    busy?: boolean
    wide?: boolean
    icon?: LucideIcon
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
            <DialogHead icon={icon} title={title} flush busy={busy} onClose={close} />
            <div className="mt-3.5">{children}</div>
        </dialog>
    )
}
