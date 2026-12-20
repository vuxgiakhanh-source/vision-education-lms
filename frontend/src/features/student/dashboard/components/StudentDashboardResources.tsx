import Link from 'next/link'
import { Activity, ArrowRight, ClipboardList, Download, Ellipsis, FileText, Folder } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useLiveRevision } from '../../../../lib/useLiveRevision'
import { formatDayMonth, formatDayMonthYear } from '../../../../lib/date'
import { listStudentExams } from '../../exams/room/services/studentExamRoomService'
import type { StudentExam } from '../../exams/room/types/studentExamRoomTypes'
import { downloadStudentMaterial, getStudentMaterials, type StudentMaterial } from '../../materials/services/studentMaterialService'
import styles from '../StudentDashboard.module.css'

const homeworkLabels = { pending: 'Chưa nộp', due_soon: 'Sắp đến hạn', overdue: 'Quá hạn', submitted: 'Đã nộp', finalizing: 'Đang chốt bài' }
const homeworkColors = { pending: 'pending', due_soon: 'due-soon', overdue: 'overdue', submitted: 'submitted', finalizing: 'pending' }

export function StudentDashboardResources({ onDocumentDetails }: {
  onDocumentDetails: (detail: { title: string; copy: string }) => void
}) {
  const [files, setFiles] = useState<StudentMaterial[] | 'failed'>()
  const [homework, setHomework] = useState<StudentExam[] | 'failed'>()
  const materialsRevision = useLiveRevision(true, 'materials', 'classes')
  const examRevision = useLiveRevision(true, 'exams', 'scores')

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

  useEffect(() => {
    let request: AbortController | undefined
    function refresh() {
      if (document.hidden) return
      request?.abort()
      request = new AbortController()
      const { signal } = request
      void listStudentExams(signal).then(items => {
        if (!signal.aborted) setHomework(items.filter(item => item.kind === 'homework').sort((first, second) =>
          Number(first.state === 'submitted') - Number(second.state === 'submitted') ||
          (first.homework_due_at ?? first.closes_at).localeCompare(second.homework_due_at ?? second.closes_at)
        ))
      }).catch(() => { if (!signal.aborted) setHomework('failed') })
    }
    refresh()
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('online', refresh)
    const timer = window.setInterval(refresh, 60_000)
    return () => {
      request?.abort()
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('online', refresh)
      window.clearInterval(timer)
    }
  }, [examRevision])

  const recentFiles = Array.isArray(files) ? files : []
  const materials = recentFiles.filter(file => file.kind !== 'exercise')
  const assignments = Array.isArray(homework) ? homework : []
  return <>
    <article className={styles.card + ' ' + styles.homeworkCard}>
      <div className={styles.cardHead}>
        <h2 className={styles.sectionTitle}><ClipboardList className={styles.icon} aria-hidden />Bài tập trong lớp</h2>
        <Link className={styles.textLink} href="/student-exams">Phòng thi ảo <ArrowRight className={styles.icon} aria-hidden /></Link>
      </div>
      {assignments.length ? <ul className={styles.itemList}>
        {assignments.slice(0, 3).map(item => {
          const due = item.homework_due_at ?? item.closes_at
          const status = item.homework_status ?? 'pending'
          return <li key={item.exam_id}>
            <Link href={`/student-exams#exam-${item.exam_id}`} className={`${styles.itemRow} ${styles.task} ${styles.homeworkRowLink}`}>
              <span className={styles.homeworkIcon}><ClipboardList className={styles.icon} aria-hidden="true" /></span>
              <div className={styles.itemSummary}>
                <p className={styles.homeworkTitle}>{item.title}</p>
                <p className={styles.homeworkMeta}><span>Hạn {formatDayMonthYear(due.slice(0, 10))} · {due.slice(11, 16)}</span>
                  <span className={styles.homeworkStatus} data-status={homeworkColors[status]}>{homeworkLabels[status]}</span>
                </p>
              </div>
              <span className={styles.smallButton} aria-hidden="true"><ArrowRight className={styles.icon} /></span>
            </Link>
          </li>
        })}
      </ul> : <p className={styles.resourceMessage}>{!homework ? 'Đang tải…' : homework === 'failed' ? 'Chưa tải được bài tập.' : 'Chưa có bài tập được giao.'}</p>}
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
    {onRetry && <button type="button" className={styles.textLink} onClick={onRetry}>Thử lại</button>}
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
