import { RetryButton } from '../../../../components/RetryButton'
import Link from 'next/link'
import { Activity, ArrowRight, ClipboardList, Download, Ellipsis, FileText, Folder } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useLiveRevision } from '../../../../lib/useLiveRevision'
import { formatDayMonth, formatDayMonthYear } from '../../../../lib/date'
import { watchStudentExams } from '../../exams/room/services/watchStudentExams'
import type { StudentExam } from '../../exams/room/types/studentExamRoomTypes'
import { downloadStudentMaterial, getStudentMaterials, type StudentMaterial } from '../../materials/services/studentMaterialService'
import styles from '../studentDashboardClasses'

const homeworkLabels = { pending: 'Chưa nộp', due_soon: 'Sắp đến hạn', overdue: 'Quá hạn', submitted: 'Đã nộp', finalizing: 'Đang chốt bài' }
const homeworkColors = { pending: 'pending', due_soon: 'due-soon', overdue: 'overdue', submitted: 'submitted', finalizing: 'pending' }

export function StudentDashboardResources({ onDocumentDetails }: {
  onDocumentDetails: (detail: { title: string; copy: string }) => void
}) {
  const [files, setFiles] = useState<StudentMaterial[] | 'failed'>()
  const [homework, setHomework] = useState<StudentExam[] | 'failed'>()
  const materialsRevision = useLiveRevision(true, 'materials', 'classes')
  const examRevision = useLiveRevision(true, 'exams', 'scores', 'personal', 'schedule')

  useEffect(() => {
    let request: AbortController | undefined
    function refresh() {
      if (document.hidden) return
      request?.abort()
      request = new AbortController()
      const { signal } = request
      void getStudentMaterials(signal).then(({ materials }) => {
        if (!signal.aborted) setFiles([...materials].sort((a, b) => b.updated_at.localeCompare(a.updated_at)))
      }).catch(() => { if (!signal.aborted) setFiles('failed') })
    }
    refresh()
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('online', refresh)
    const timer = window.setInterval(refresh, 90_000)
    return () => {
      request?.abort()
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('online', refresh)
      window.clearInterval(timer)
    }
  }, [materialsRevision])

  useEffect(() => watchStudentExams('homework', setHomework, () => setHomework('failed')), [examRevision])

  const recentFiles = Array.isArray(files) ? files : []
  const materials = recentFiles.filter(file => file.kind !== 'exercise')
  return <>
    <article className={styles.card + ' ' + styles.homeworkCard}>
      <div className={styles.cardHead}>
        <h2 className={styles.sectionTitle}><ClipboardList className={styles.icon} aria-hidden />Bài tập trong lớp</h2>
        <Link className={styles.textLink} href="/student-exams">Phòng thi ảo <ArrowRight className={styles.icon} aria-hidden /></Link>
      </div>
      <StudentHomeworkList items={homework} limit={3} showWeek />
    </article>
    <article className={styles.card + ' ' + styles.materialsCard}>
      <div className={styles.cardHead}>
        <h2 className={styles.sectionTitle}><Folder className={styles.icon} aria-hidden />Tài liệu lớp học</h2>
        <Link className={styles.textLink} href="/student-materials">Xem tất cả <ArrowRight className={styles.icon} aria-hidden /></Link>
      </div>
      <StudentDashboardMaterialList files={Array.isArray(files) ? materials.slice(0, 3) : files} onDocumentDetails={onDocumentDetails} />
    </article>
    <aside className={styles.card + ' ' + styles.activityCard}>
      <div className={styles.cardHead}>
        <h2 className={styles.sectionTitle}><Activity className={styles.icon} aria-hidden />Hoạt động gần đây</h2>
      </div>
      {recentFiles.length ? <ol className={styles.activityList}>
        {recentFiles.slice(0, 3).map(file => {
          const isExercise = file.kind === 'exercise'
          const Icon = isExercise ? ClipboardList : FileText
          return <li key={file.id} data-activity={isExercise ? 'exercise' : 'material'}>
            <span className={styles.activityIcon}><Icon className={styles.icon} aria-hidden /></span>
            <div><strong className={styles.activityTitle}>{isExercise ? 'Cập nhật phiếu bài tập' : 'Cập nhật tài liệu'}</strong><p>{file.name}</p>
              <time dateTime={file.updated_at}>{formatDayMonth(file.updated_at.slice(0, 10))}</time></div>
          </li>
        })}
      </ol> : <p className={styles.resourceMessage}>{!files ? 'Đang tải…' : files === 'failed' ? 'Chưa tải được hoạt động.' : 'Chưa có hoạt động.'}</p>}
    </aside>
  </>
}

export function StudentHomeworkList({ items, limit, showWeek, empty = 'Chưa có bài tập được giao.' }: {
  items: StudentExam[] | 'failed' | undefined
  limit?: number
  showWeek?: boolean
  empty?: string
}) {
  if (!items) return <p className={styles.resourceMessage}>Đang tải…</p>
  if (items === 'failed') return <p className={styles.resourceMessage}>Chưa tải được bài tập.</p>
  if (items.length === 0) return <p className={styles.resourceMessage}>{empty}</p>
  // Bài chưa nộp đứng trước, rồi tới bài gần hạn hơn.
  const sorted = [...items].sort((first, second) =>
    Number(first.state === 'submitted') - Number(second.state === 'submitted') ||
    (first.homework_due_at ?? first.closes_at).localeCompare(second.homework_due_at ?? second.closes_at))
  return <ul className={styles.itemList}>
    {sorted.slice(0, limit).map(item => {
      const due = item.homework_due_at ?? item.closes_at
      const status = item.homework_status ?? 'pending'
      return <li key={item.exam_id}>
        <Link href={`/student-exams#exam-${item.exam_id}`} className={`${styles.itemRow} ${styles.task} ${styles.homeworkRowLink}`}>
          <span className={styles.homeworkIcon}><ClipboardList className={styles.icon} aria-hidden="true" /></span>
          <div className={styles.itemSummary}>
            <p className={styles.homeworkTitle}>{showWeek && item.homework_week ? `Buổi ${item.homework_week} · ` : null}{item.title}</p>
            <p className={styles.homeworkMeta}><span>Hạn {formatDayMonthYear(due.slice(0, 10))} · {due.slice(11, 16)}</span>
              <span className={styles.homeworkStatus} data-status={homeworkColors[status]}>{homeworkLabels[status]}</span>
            </p>
          </div>
          {showWeek ? <span className={styles.smallButton} aria-hidden="true"><ArrowRight className={styles.icon} /></span>
            : <span data-open={item.state === 'open' || item.state === 'in_progress' || undefined}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#e7effb] px-3 py-2 text-sm font-bold text-[#205684] data-open:bg-[#235e9f] data-open:text-white">
              {homeworkAction(item)}<ArrowRight size={16} aria-hidden="true" />
            </span>}
        </Link>
      </li>
    })}
  </ul>
}

function homeworkAction({ state }: StudentExam) {
  return state === 'open' ? 'Làm bài' : state === 'in_progress' ? 'Làm tiếp' : state === 'submitted' ? 'Xem bài làm' : 'Xem'
}

export function StudentDashboardMaterialList({ files, empty = 'Chưa có tài liệu.', onDocumentDetails, onRetry }: {
  files: StudentMaterial[] | 'failed' | undefined
  empty?: string
  onDocumentDetails: (detail: { title: string; copy: string }) => void
  onRetry?: () => void
}) {
  const [downloading, setDownloading] = useState<number>()
  const [downloadError, setDownloadError] = useState(false)

  async function download(file: StudentMaterial) {
    setDownloading(file.id)
    setDownloadError(false)
    try { await downloadStudentMaterial(file) }
    catch { setDownloadError(true) }
    finally { setDownloading(undefined) }
  }

  if (!files) return <p className={styles.resourceMessage} role="status">Đang tải tài liệu…</p>
  if (files === 'failed') return <p className={styles.resourceMessage} role="alert">Chưa tải được tài liệu.{' '}
    {onRetry && <RetryButton onClick={onRetry} />}
  </p>
  if (files.length === 0) return <p className={styles.resourceMessage}>{empty}</p>

  return <>
    <ul className={styles.itemList}>
      {files.map(file => {
        const extension = file.name.match(/\.([a-z\d]{1,5})$/i)?.[1].toLowerCase() ?? ''
        const bytes = file.size_bytes
        const size = bytes === undefined ? null : bytes >= 1024 * 1024
          ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${(bytes / 1024).toFixed(1)} KB`
        const meta = [size, `Cập nhật ${formatDayMonth(file.updated_at.slice(0, 10))}`].filter(Boolean).join(' · ')
        const showDetails = () => onDocumentDetails({ title: file.name, copy: [file.description, file.topic, meta].filter(Boolean).join(' · ') })
        return <li key={file.id} className={styles.itemRow + ' ' + styles.document}>
          <span className={styles.fileType} data-extension={extension} aria-hidden="true"><span>{extension.toUpperCase() || 'TỆP'}</span></span>
          <div className={styles.itemSummary}>
            <button type="button" className={styles.itemName} onClick={showDetails}>{file.name}</button>
            <p>{downloading === file.id ? 'Đang tải…' : meta}</p>
          </div>
          <button type="button" className={styles.smallButton} aria-label={'Tải ' + file.name}
            disabled={downloading !== undefined} onClick={() => void download(file)}>
            <Download className={styles.icon} aria-hidden="true" />
          </button>
          <button type="button" className={styles.smallButton} aria-label={'Chi tiết ' + file.name} onClick={showDetails}>
            <Ellipsis className={styles.icon} aria-hidden="true" />
          </button>
        </li>
      })}
    </ul>
    {downloadError && <p role="alert" className={styles.resourceError}>Không tải được tệp. Em thử lại nhé.</p>}
  </>
}
