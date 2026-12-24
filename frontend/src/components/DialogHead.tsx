import type { ReactNode, Ref } from 'react'
import { X, type LucideIcon } from 'lucide-react'
import { dialogClose, dialogHead, dialogIcon, dialogTitle } from './buttonClasses'

/** Đầu hộp thoại dùng chung: biểu tượng, tiêu đề, dòng phụ và nút X. Không truyền onClose thì X đóng chính hộp thoại chứa nó. */
export function DialogHead({ icon: Icon, title, id, note, flush = false, busy = false, closeLabel = 'Đóng', focusClose = false, headingRef, onClose }: {
    icon: LucideIcon
    title: ReactNode
    id?: string
    note?: ReactNode
    /** Hộp thoại đã có lề riêng nên phần đầu không thêm lề. */
    flush?: boolean
    busy?: boolean
    closeLabel?: string
    focusClose?: boolean
    headingRef?: Ref<HTMLHeadingElement>
    onClose?: () => void
}) {
    return <header className={dialogHead + (flush ? ' m-0! p-0!' : ' m-0! px-[18px]! pt-4! pb-3!')}>
        <span className={dialogIcon}><Icon aria-hidden="true" /></span>
        <div className="min-w-0! flex-1!">
            <h2 id={id} ref={headingRef} tabIndex={headingRef ? -1 : undefined} className={dialogTitle}>{title}</h2>
            {note && <div className="mt-0.5! text-[13px]! leading-[1.4]! font-normal! text-[#465e82]!">{note}</div>}
        </div>
        <button type="button" className={dialogClose} aria-label={closeLabel} disabled={busy} autoFocus={focusClose}
            onClick={event => onClose ? onClose() : event.currentTarget.closest('dialog')?.close()}><X aria-hidden="true" /></button>
    </header>
}
