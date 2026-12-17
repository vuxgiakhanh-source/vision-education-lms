import Link from 'next/link'
import { ArrowRight, ClipboardList, Download, FileText, Folder, GraduationCap } from 'lucide-react'
import { useEffect, useState } from 'react'
import { formatDayMonth } from '../../../../lib/date'
import { listStudentExams } from '../../exams/room/services/studentExamRoomService'
import type { StudentExam } from '../../exams/room/types/studentExamRoomTypes'
import { downloadStudentMaterial, getStudentMaterials, type StudentMaterial } from '../../materials/services/studentMaterialService'
import styles from '../StudentDashboard.module.css'

const status = { in_progress: 'Đang làm', open: 'Đang mở', lobby: 'Phòng chờ', upcoming: 'Sắp tới' }

export function StudentDashboardResources() {
  const [files, setFiles] = useState<StudentMaterial[] | 'failed'>()
  const [exams, setExams] = useState<StudentExam[] | 'failed'>()
  const [downloading, setDownloading] = useState<number>()
  const [downloadError, setDownloadError] = useState(false)

  useEffect(() => {
    let request: AbortController | undefined
    function refresh() {
      if (document.hidden) return
      request?.abort()
      request = new AbortController()
      const { signal } = request
      void getStudentMaterials(signal).then(({ materials }) => {
        if (!signal.aborted) setFiles([...materials].sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, 3))
      }).catch(() => { if (!signal.aborted) setFiles('failed') })
      void listStudentExams(signal).then(rows => {
        if (signal.aborted) return
        const order = Object.keys(status)
        setExams(rows.filter(row => row.state in status).sort((a, b) =>
          order.indexOf(a.state) - order.indexOf(b.state) || a.opens_at.localeCompare(b.opens_at)
        ).slice(0, 3))
      }).catch(() => { if (!signal.aborted) setExams('failed') })
    }
    refresh()
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('online', refresh)
    return () => {
      request?.abort()
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('online', refresh)
    }
  }, [])

  async function download(file: StudentMaterial) {
    setDownloading(file.id)
    setDownloadError(false)
    try { await downloadStudentMaterial(file) }
    catch { setDownloadError(true) }
    finally { setDownloading(undefined) }
  }

  return <>
    <article className={styles.card + ' ' + styles.materialsCard}>
      <div className={styles.cardHead}>
        <h2 className={styles.sectionTitle}><Folder className={styles.icon} aria-hidden />Tài liệu mới</h2>
        <Link className={styles.textLink} href="/student-materials">Mở kho <ArrowRight className={styles.icon} aria-hidden /></Link>
      </div>
      {Array.isArray(files) && files.length ? <div className={styles.resources}>
        {files.map(file => <button key={file.id} type="button" className={styles.resource}
          aria-label={'Tải ' + file.name} disabled={downloading !== undefined} onClick={() => void download(file)}>
          <FileText aria-hidden />
          <span><strong>{file.name}</strong><small>{downloading === file.id ? 'Đang tải…' :
            [file.teaching_week && 'Tuần ' + file.teaching_week, formatDayMonth(file.updated_at.slice(0, 10))].filter(Boolean).join(' · ')}</small></span>
          <Download aria-hidden />
        </button>)}
      </div> : <p className={styles.resourceMessage}>{!files ? 'Đang tải…' : files === 'failed' ? 'Chưa tải được tài liệu.' : 'Chưa có tài liệu.'}</p>}
      {downloadError && <p role="alert" className={styles.checkInMessage}>Không tải được tệp. Em thử lại nhé.</p>}
    </article>
    <article className={styles.card + ' ' + styles.examCard}>
      <div className={styles.cardHead}>
        <h2 className={styles.sectionTitle}><GraduationCap className={styles.icon} aria-hidden />Kỳ thi</h2>
        <Link className={styles.textLink} href="/student-exams">Phòng thi ảo <ArrowRight className={styles.icon} aria-hidden /></Link>
      </div>
      {Array.isArray(exams) && exams.length ? <div className={styles.resources}>
        {exams.map(exam => <Link key={exam.exam_id} href={`/student-exams#exam-${exam.exam_id}`} className={styles.resource}>
          <ClipboardList aria-hidden />
          <span><strong>{exam.title}</strong><small>{status[exam.state as keyof typeof status]} · {formatDayMonth(exam.opens_at.slice(0, 10))} · {exam.duration_minutes} phút</small></span>
          <ArrowRight aria-hidden />
        </Link>)}
      </div> : <p className={styles.resourceMessage}>{!exams ? 'Đang tải…' : exams === 'failed' ? 'Chưa tải được kỳ thi.' : 'Chưa có kỳ thi sắp tới.'}</p>}
    </article>
  </>
}
