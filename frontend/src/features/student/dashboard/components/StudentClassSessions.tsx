import { RetryButton } from '../../../../components/RetryButton'
import { ArrowRight, ChevronDown, ClipboardList, Folder } from 'lucide-react'
import { useId, useState, type ReactNode } from 'react'
import { formatLocalTimeRange } from '../../../../lib/date'
import type { WeeklySessionResponse } from '../../schedule/weekly/types/weeklyScheduleTypes'
import type { StudentMaterialLibrary } from '../../materials/services/studentMaterialService'
import type { StudentAttendanceResponse } from '../services/studentAttendanceService'
import type { StudentExam } from '../../exams/room/types/studentExamRoomTypes'
import { StudentDashboardMaterialList, StudentHomeworkList } from './StudentDashboardResources'
import { sessionResources, useStudentClassSessions } from './useStudentClassSessions'
import styles from '../studentDashboardClasses'

function SessionResourceButton({ panelId, title, type, expanded, onToggle }: {
  panelId: string
  title: string
  type: 'documents' | 'homework'
  expanded: boolean
  onToggle: () => void
}) {
  const Icon = type === 'homework' ? ClipboardList : Folder
  return (
    <button type="button" className={styles.weekResource} data-resource={type} aria-expanded={expanded} aria-controls={panelId} onClick={onToggle}>
      <span className={styles.resourceSymbol}><Icon className={styles.icon} aria-hidden="true" /></span>
      <span>{title}</span>
      <ChevronDown className={styles.icon + ' ' + styles.resourceChevron} aria-hidden="true" />
    </button>
  )
}

type DocumentDetails = (detail: { title: string; copy: string }) => void

function StudentSessionRow({ session, upcoming, actions, library, homework, onDocumentDetails, onRetryMaterials }: {
  session: Omit<WeeklySessionResponse, 'class_name'> & { class_name: string | null }
  upcoming?: boolean
  actions?: ReactNode
  library: StudentMaterialLibrary | 'failed' | undefined
  homework: StudentExam[] | 'failed' | undefined
  onDocumentDetails: DocumentDetails
  onRetryMaterials: () => void
}) {
  const rowId = useId()
  const [documentsOpen, setDocumentsOpen] = useState(false)
  const [homeworkOpen, setHomeworkOpen] = useState(false)
  const [, month, day] = session.starts_at.slice(0, 10).split('-')
  const documentsId = `${rowId}-documents`
  const homeworkId = `${rowId}-homework`
  const { materials, assigned } = sessionResources(session, library, homework)
  const exercises = Array.isArray(materials) ? materials.filter(file => file.kind === 'exercise') : materials

  return (
    <section aria-labelledby={rowId} data-upcoming={upcoming || undefined}>
      <div className={styles.weekTitle}>
        <span className={styles.weekDate}><strong>{day}</strong><span>Tháng {Number(month)}</span></span>
      </div>
      <div className={styles.weekSessions}>
        <article className={styles.weekSession}>
          <div>
            <h4 id={rowId}>{session.topic.trim() || 'Buổi học'}</h4>
            <div className={styles.lessonMeta}>
              {session.teaching_week !== null && <span>Buổi {session.teaching_week}</span>}
              <span>{formatLocalTimeRange(session.starts_at, session.ends_at)}</span>
              {session.class_name && <span>{session.class_name}</span>}
            </div>
          </div>
        </article>
      </div>
      <div className={styles.weekResources}>
        <SessionResourceButton panelId={documentsId} title="Tài liệu" type="documents" expanded={documentsOpen} onToggle={() => setDocumentsOpen(open => !open)} />
        <SessionResourceButton panelId={homeworkId} title="Bài tập của buổi" type="homework" expanded={homeworkOpen} onToggle={() => setHomeworkOpen(open => !open)} />
      </div>
      <div className={styles.weekStatus}>
        {upcoming ? actions : <span className={`${styles.pill} ${styles.neutral}`}>Đã qua</span>}
      </div>
      <div id={documentsId} className={styles.weekResourcePanel} hidden={!documentsOpen}>
        <StudentDashboardMaterialList files={Array.isArray(materials) ? materials.filter(file => file.kind !== 'exercise') : materials}
          empty="Chưa có tài liệu cho buổi này." onDocumentDetails={onDocumentDetails} onRetry={onRetryMaterials} />
      </div>
      <div id={homeworkId} className={styles.weekResourcePanel} hidden={!homeworkOpen}>
        <StudentHomeworkList items={assigned} empty="Chưa có bài tập cho buổi này." />
        {(!Array.isArray(exercises) || exercises.length > 0) && <StudentDashboardMaterialList files={exercises}
          onDocumentDetails={onDocumentDetails} onRetry={onRetryMaterials} />}
      </div>
    </section>
  )
}

export function StudentClassSessions({ current, actions, onDocumentDetails }: {
  current: StudentAttendanceResponse
  actions: ReactNode
  onDocumentDetails: DocumentDetails
}) {
  const { past, library, homework, loading, failed, reload, showEarlier, retryMaterials } = useStudentClassSessions(current)

  return (
    <>
      <div className={styles.sessionList}>
        {current.lesson && <StudentSessionRow key={current.lesson.id} session={current.lesson} upcoming actions={actions}
          library={library} homework={homework} onDocumentDetails={onDocumentDetails} onRetryMaterials={retryMaterials} />}
        {past.map(session => <StudentSessionRow key={session.id} session={session}
          library={library} homework={homework} onDocumentDetails={onDocumentDetails} onRetryMaterials={retryMaterials} />)}
      </div>
      <div className={styles.sessionHistoryControls}>
        {loading ? <p role="status">Đang tải lịch các buổi trước…</p> : failed ? <>
          <p role="alert">Không tải được lịch các buổi trước.</p>
          <RetryButton onClick={reload} />
        </> : <>
          {past.length === 0 && <p>Chưa có buổi đã qua trong các tuần đang xem.</p>}
          <button type="button" className={styles.textLink} onClick={showEarlier}>Xem tuần trước <ArrowRight className={styles.icon} aria-hidden="true" /></button>
        </>}
      </div>
    </>
  )
}
