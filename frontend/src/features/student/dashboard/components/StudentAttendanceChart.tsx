import type { CSSProperties } from 'react'
import type { StudentAttendanceTotals } from '../services/studentAttendanceService'
import styles from '../studentDashboardClasses'

/** Vòng tròn tỷ lệ có mặt kèm chú thích. Chỉ dùng khi đã có ít nhất một buổi được điểm danh. */
export function StudentAttendanceChart({ totals: { present, absent } }: { totals: StudentAttendanceTotals }) {
  const percentage = Math.round(100 * present / (present + absent))
  return (
    <div className={styles.attendanceBody}>
      <div className={styles.ring} role="img" aria-label={percentage + '% có mặt'} style={{ '--part': percentage + '%' } as CSSProperties}>
        <div className={styles.ringCopy}><strong>{percentage}%</strong><span>Có mặt</span></div>
      </div>
      <ul className={styles.legend}>
        <li><i className={styles.marker + ' ' + styles.present} />Có mặt: <span>{present} buổi</span></li>
        <li><i className={styles.marker + ' ' + styles.absent} />Vắng: <span>{absent} buổi</span></li>
      </ul>
    </div>
  )
}
