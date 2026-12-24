import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

/**
 * Khối "chưa có dữ liệu" dùng chung: giữ chỗ trong thẻ thay vì để thẻ co lại còn một dòng chữ.
 * Chỉ dùng cho trạng thái trống thật, không dùng cho đang tải hay lỗi.
 * Thẻ chứa khối này tự kéo cao bằng thẻ bên cạnh (xem quy tắc :has([data-empty-state]) trong CSS của màn).
 * Sau này thay `icon` bằng hình linh vật mờ.
 */
export function StudentExamEmptyState({ icon: Icon, title, children, action, className }: {
    icon: LucideIcon
    title: string
    children?: ReactNode
    action?: ReactNode
    className?: string
}) {
    return (
        <div data-empty-state="" className={[
            'flex flex-1 flex-col items-center justify-center gap-[.35rem] px-4 py-5 text-center',
            'min-h-[var(--empty-state-min,11rem)] max-[30rem]:[--empty-state-min:8rem]',
            className,
        ].filter(Boolean).join(' ')}>
            <span aria-hidden="true" className="mb-[.35rem] grid size-14 place-items-center rounded-full bg-[#eef4fc] text-[#8eabd3] opacity-85 max-[30rem]:size-11">
                <Icon className="size-[1.6rem] stroke-[1.6] max-[30rem]:size-[1.3rem]" />
            </span>
            <p className="m-0 text-[.92rem] font-bold text-[#29476e]">{title}</p>
            {children && <p className="m-0 max-w-[26rem] text-[.84rem] leading-[1.5] text-[#5b6f8f]">{children}</p>}
            {action}
        </div>
    )
}
