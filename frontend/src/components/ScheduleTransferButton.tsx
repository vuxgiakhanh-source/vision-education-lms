import type { MouseEventHandler } from 'react'
import { ArrowLeftRight, ChevronRight } from 'lucide-react'

export function ScheduleTransferButton({ label, onClick }: {
    label: string
    onClick: MouseEventHandler<HTMLButtonElement>
}) {
    return (
        <button type="button" aria-haspopup="dialog" onClick={onClick}
            className="flex min-h-[calc(3.25*var(--student-unit,1rem))] w-full cursor-pointer items-center justify-between gap-2
                rounded-[var(--student-unit,1rem)] [background:var(--dashboard-action-fill)] px-[var(--student-unit,1rem)] py-2
                text-start text-[length:calc(.90625*var(--student-unit,1rem))] font-semibold text-white
                shadow-[0_4px_12px_#15468027] hover:[background:#174f91]">
            <span className="flex items-center gap-2.5">
                <ArrowLeftRight aria-hidden="true" className="size-[18px] shrink-0" strokeWidth={2.2} />
                <span>{label}</span>
            </span>
            <ChevronRight aria-hidden="true" className="size-[18px] shrink-0" strokeWidth={2.2} />
        </button>
    )
}
