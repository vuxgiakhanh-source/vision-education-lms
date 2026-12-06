import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import styles from './EmptyState.module.css'

/**
 * Khối "chưa có dữ liệu" dùng chung: giữ chỗ trong thẻ thay vì để thẻ co lại còn một dòng chữ.
 * Chỉ dùng cho trạng thái trống thật, không dùng cho đang tải hay lỗi.
 * Thẻ chứa khối này tự kéo cao bằng thẻ bên cạnh (xem quy tắc :has([data-empty-state]) trong CSS của màn).
 * Sau này thay `icon` bằng hình linh vật mờ.
 */
export function EmptyState({ icon: Icon, title, children, action, className }: {
    icon: LucideIcon
    title: string
    children?: ReactNode
    action?: ReactNode
    className?: string
}) {
    return (
        <div className={className ? `${styles.empty} ${className}` : styles.empty} data-empty-state="">
            <span className={styles.art} aria-hidden="true"><Icon /></span>
            <p className={styles.title}>{title}</p>
            {children && <p className={styles.description}>{children}</p>}
            {action}
        </div>
    )
}
