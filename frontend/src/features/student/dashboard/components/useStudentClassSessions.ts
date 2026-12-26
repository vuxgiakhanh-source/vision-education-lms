import { useEffect, useState } from 'react'
import { addCalendarDays, parseCenterDateTime } from '../../../../lib/date'
import { useLiveRevision } from '../../../../lib/useLiveRevision'
import { watchStudentExams } from '../../exams/room/services/watchStudentExams'
import type { StudentExam } from '../../exams/room/types/studentExamRoomTypes'
import { getStudentMaterials, type StudentMaterialLibrary } from '../../materials/services/studentMaterialService'
import { getWeeklyScheduleResponse } from '../../schedule/weekly/services/weeklyScheduleService'
import type { WeeklySessionResponse } from '../../schedule/weekly/types/weeklyScheduleTypes'
import type { StudentAttendanceResponse } from '../services/studentAttendanceService'

export type ClassSession = Omit<WeeklySessionResponse, 'class_name'> & { class_name: string | null }

/** Tài liệu và bài tập gắn với đúng buổi và khối của buổi đó. */
export function sessionResources(session: ClassSession, library: StudentMaterialLibrary | 'failed' | undefined, homework: StudentExam[] | 'failed' | undefined) {
  const materials = !library || library === 'failed' ? library
    : session.grade !== library.grade || session.teaching_week === null ? []
    // Kho có tài liệu của cả ba khối nên phải so cả khối lẫn buổi.
    : library.materials.filter(file => file.grade === session.grade && file.teaching_week === session.teaching_week)
  const assigned = !Array.isArray(homework) ? homework
    : session.teaching_week === null ? [] : homework.filter(item => item.homework_week === session.teaching_week && item.homework_grade === session.grade)
  return { materials, assigned }
}

/** Các buổi đã qua của em, kèm tài liệu và bài tập. Mỗi lần xem thêm lùi `weekStep` tuần. */
export function useStudentClassSessions(current: StudentAttendanceResponse, weekStep = 1) {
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
  const firstWeek = previousDate ?? addCalendarDays(monday, -7 * (weekStep - 1))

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

  function reload() {
    setFailed(false)
    setLoading(true)
    setRetry(value => value + 1)
  }

  function showEarlier() {
    setLoading(true)
    setPreviousDate(addCalendarDays(firstWeek, -7 * weekStep))
  }

  return { past, library, homework, loading, failed, reload, showEarlier, retryMaterials }
}
