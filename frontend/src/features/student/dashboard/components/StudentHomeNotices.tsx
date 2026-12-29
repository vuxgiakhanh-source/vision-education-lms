import { Bell } from 'lucide-react'
import { noticeTime, noticeView, openNotice } from '../../../../components/layout/NotificationPopover'
import { studentNoticesId } from '../../../../components/layout/student/StudentHeader'
import { useStudentNoticeHistory } from '../../../../components/layout/student/StudentPhoneNotices'
import styles from '../studentDashboardClasses'

/** Ba tin mới nhất trên Trang chủ, cùng dữ liệu với chuông. */
export function StudentHomeNotices() {
  const history = useStudentNoticeHistory()
  const notices = history?.recent?.flatMap(row => {
    const view = noticeView(row, history.links)
    return view ? [{ row, ...view }] : []
  }).slice(0, 3)
  return (
    <aside className={styles.card + ' ' + styles.activityCard} aria-labelledby="student-home-notices">
      <div className={styles.cardHead}>
        <h2 id="student-home-notices" className={styles.sectionTitle + ' whitespace-nowrap'}><Bell className={styles.icon} aria-hidden="true" />Thông báo</h2>
        <button type="button" className={styles.textLink} popoverTarget={studentNoticesId} aria-label="Xem tất cả thông báo">
          Tất cả
        </button>
      </div>
      {history && notices?.length ? <ol className={styles.activityList}>
        {notices.map(({ row, Icon, colors, title, text, href }) => (
          <li key={row.id} data-unread={!row.is_read || undefined}>
            <span className={styles.activityIcon + ' ' + colors} aria-hidden="true"><Icon className={styles.icon} /></span>
            <a href={href} className="group min-w-0" onClick={event => void openNotice(event, row, history.mark)}>
              <strong className={styles.activityTitle}>{title}{!row.is_read && <span className="sr-only"> (chưa đọc)</span>}</strong>
              <p title={text}>{text}</p>
              <time dateTime={row.created_at}>{noticeTime(row.created_at)}</time>
            </a>
          </li>
        ))}
      </ol> : <p className={styles.resourceMessage}>{notices ? 'Chưa có thông báo.' : history?.failed ? 'Chưa tải được thông báo.' : 'Đang tải…'}</p>}
    </aside>
  )
}
