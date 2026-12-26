import type { MouseEventHandler } from 'react'
import { ArrowLeftRight, ChevronRight } from 'lucide-react'

export function ScheduleTransferButton({ label, onClick, className }: {
    label: string
    onClick: MouseEventHandler<HTMLButtonElement>
    /** Thay kiểu nút mặc định khi màn chứa nút có nút riêng. */
    className?: string
}) {
    if (className) return (
        <button type="button" aria-haspopup="dialog" onClick={onClick} className={className}>
            <ArrowLeftRight aria-hidden="true" size={18} strokeWidth={1.9} />{label}
        </button>
    )
    return (
        <button type="button" aria-haspopup="dialog" onClick={onClick}
            className="flex min-h-[calc(3.25*var(--student-unit,1rem))] w-full cursor-pointer items-center justify-between gap-2
                rounded-[var(--student-unit,1rem)] [background:#235e9f] px-[var(--student-unit,1rem)] py-2
                text-start text-[length:calc(.90625*var(--student-unit,1rem))] font-semibold text-white
                shadow-[0_4px_12px_#15468027] hover:[background:#174c85]">
            <span className="flex items-center gap-2.5">
                <ArrowLeftRight aria-hidden="true" className="size-[18px] shrink-0" strokeWidth={2.2} />
                <span>{label}</span>
            </span>
            <ChevronRight aria-hidden="true" className="size-[18px] shrink-0" strokeWidth={2.2} />
        </button>
    )
}
