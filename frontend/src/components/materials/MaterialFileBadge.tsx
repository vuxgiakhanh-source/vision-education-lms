import styles from './MaterialFileBadge.module.css'

export function MaterialFileBadge({ name }: { name: string }) {
    const ext = name.match(/\.([a-z\d]{1,5})$/i)?.[1].toUpperCase() ?? 'TỆP'
    return (
        <span className={styles.badge} data-ext={ext} aria-hidden="true">
            <span>{ext}</span>
        </span>
    )
}
