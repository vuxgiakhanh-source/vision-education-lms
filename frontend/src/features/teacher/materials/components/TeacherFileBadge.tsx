import styles from './TeacherFileBadge.module.css'

export function TeacherFileBadge({ name }: { name: string }) {
    const ext = name.match(/\.([a-z\d]{1,5})$/i)?.[1].toUpperCase() ?? 'TỆP'
    return (
        <span className={styles.badge} data-ext={ext} aria-hidden="true">
            <span>{ext}</span>
        </span>
    )
}