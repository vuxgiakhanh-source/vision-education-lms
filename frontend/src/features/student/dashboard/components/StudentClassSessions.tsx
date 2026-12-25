import { RetryButton } from '../../../../components/RetryButton'
import { useLiveRevision } from '../../../../lib/useLiveRevision'
import { ArrowRight, ChevronDown, ClipboardList, Folder } from 'lucide-react'
import { useEffect, useId, useState, type ReactNode } from 'react'
import { addCalendarDays, formatLocalTimeRange, parseCenterDateTime } from '../../../../lib/date'
import { getWeeklyScheduleResponse } from '../../schedule/weekly/services/weeklyScheduleService'
import type { WeeklySessionResponse } from '../../schedule/weekly/types/weeklyScheduleTypes'
import { getStudentMaterials, type StudentMaterialLibrary } from '../../materials/services/studentMaterialService'
import type { StudentAttendanceResponse } from '../services/studentAttendanceService'
import { watchStudentExams } from '../../exams/room/services/watchStudentExams'
import type { StudentExam } from '../../exams/room/types/studentExamRoomTypes'
import { StudentDashboardMaterialList, StudentHomeworkList } from './StudentDashboardResources'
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
  const materials = !library || library === 'failed' ? library
    : session.grade !== library.grade || session.teaching_week === null ? []
    : library.materials.filter(file => file.teaching_week === session.teaching_week)
  const exercises = Array.isArray(materials) ? materials.filter(file => file.kind === 'exercise') : materials
  const assigned = !Array.isArray(homework) ? homework
    : session.teaching_week === null ? [] : homework.filter(item => item.homework_week === session.teaching_week && item.homework_grade === session.grade)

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
  const [previousDate, setPreviousDate] = useState<string>()
  const [sessions, setSessions] = useState<WeeklySessionResponse[]>([])
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  const [library, setLibrary] = useState<StudentMaterialLibrary | 'failed'>()
  const [homework, setHomework] = useState<StudentExam[] | 'failed'>()
  const [materialsRetry, setMaterialsRetry] = useState(0)
  const live = useLiveRevision(true, 'materials')
  const examRevision = useLiveRevision(true, 'exams', 'scores', 'personal', 'schedule')
  const scheduleRevision = useLiveRevision(true, 'schedule', 'personal', 'classes')
  const today = current.server_now.slice(0, 10)
  const monday = addCalendarDays(today, -((new Date(today).getUTCDay() + 6) % 7))
  const firstWeek = previousDate ?? monday

  useEffect(() => {
    const controller = new AbortController()
    void getStudentMaterials(controller.signal).then(data => {
      if (!controller.signal.aborted) setLibrary(data)
    }, () => {
      if (!controller.signal.aborted) setLibrary('failed')
    })
    return () => controller.abort()
  }, [materialsRetry, current.lesson?.grade, live])

  useEffect(() => watchStudentExams('homework', setHomework, () => setHomework('failed')), [examRevision])

  function retryMaterials() {
    setLibrary(undefined)
    setMaterialsRetry(value => value + 1)
  }

  useEffect(() => {
    const controller = new AbortController()
    async function refresh() {
      const next: WeeklySessionResponse[] = []
      const weekCount = 1 + (Date.parse(monday) - Date.parse(firstWeek)) / (7 * 86400000)
      for (let offset = 0; offset < weekCount; offset += 8) {
        const week = await getWeeklyScheduleResponse(
          addCalendarDays(firstWeek, offset * 7), controller.signal, Math.min(8, weekCount - offset),
        )
        if (controller.signal.aborted) return
        const assigned = new Set(week.my_session_ids)
        next.push(...week.sessions.filter(session => assigned.has(session.id)))
      }
      setSessions(next)
      setFailed(false)
    }
    void refresh().catch(() => {
      if (!controller.signal.aborted) setFailed(true)
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [firstWeek, monday, retry, scheduleRevision])

  const now = parseCenterDateTime(current.server_now)
  const past = [...new Map(sessions.map(session => [session.id, session])).values()]
    .filter(session => session.id !== current.lesson?.id && parseCenterDateTime(session.ends_at) <= now)
    .sort((a, b) => parseCenterDateTime(b.starts_at) - parseCenterDateTime(a.starts_at))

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
          <RetryButton onClick={() => {
            setFailed(false)
            setLoading(true)
            setRetry(value => value + 1)
          }} />
        </> : <>
          {past.length === 0 && <p>Chưa có buổi đã qua trong các tuần đang xem.</p>}
          <button type="button" className={styles.textLink} onClick={() => {
            setLoading(true)
            setPreviousDate(addCalendarDays(firstWeek, -7))
          }}>Xem tuần trước <ArrowRight className={styles.icon} aria-hidden="true" /></button>
        </>}
      </div>
    </>
  )
}
