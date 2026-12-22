import type { MouseEventHandler } from 'react'
import { ArrowLeftRight, ChevronRight } from 'lucide-react'
import styles from './ScheduleTransferButton.module.css'

export function ScheduleTransferButton({ label, onClick }: {
    label: string
    onClick: MouseEventHandler<HTMLButtonElement>
}) {
    return (
        <button type="button" aria-haspopup="dialog" onClick={onClick} className={styles.transferButton}>
            <span className="flex items-center gap-2.5">
                <ArrowLeftRight aria-hidden="true" className="size-[18px] shrink-0" strokeWidth={2.2} />
                <span>{label}</span>
            </span>
            <ChevronRight aria-hidden="true" className="size-[18px] shrink-0" strokeWidth={2.2} />
        </button>
    )
}
