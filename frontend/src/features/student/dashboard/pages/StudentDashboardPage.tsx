'use client'

import { DialogHead } from '../../../../components/DialogHead'
import { RetryButton } from '../../../../components/RetryButton'
import { useLiveRevision } from '../../../../lib/useLiveRevision'
import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'
import { ArrowRight, Calculator, CalendarDays, ChartNoAxesColumnIncreasing, Clock, House, Users, Info } from 'lucide-react'
import { StudentPageBanner } from '../../../../components/layout/student/StudentPageBanner'
import { StudentAttendanceChart } from '../components/StudentAttendanceChart'
import { StudentClassMembers } from '../components/StudentClassMembers'
import { StudentClassSessions } from '../components/StudentClassSessions'
import { StudentHomeNotices } from '../components/StudentHomeNotices'
import { StudentDashboardResources } from '../components/StudentDashboardResources'
import { StudentPhoneHome } from '../components/StudentPhoneHome'
import { StudentPhoneMembers } from '../components/StudentPhoneMembers'
import { StudentPhoneSessions } from '../components/StudentPhoneSessions'
import { usePhone } from '../../../../lib/usePhone'
import { StudentSelfAttendance } from '../components/StudentSelfAttendance'
import { useStudentAttendance } from '../components/useStudentAttendance'
import { getStudentClassMembers, type StudentClassRoster } from '../services/studentClassService'
import { StudentScoreForms } from '../components/StudentScoreForms'
import { CENTER_TIME_ZONE, formatLocalTimeRange, getSessionShift, parseCenterDateTime } from '../../../../lib/date'
import styles from '../studentDashboardClasses'

const tabs = [
  { id: 'overview', label: 'Tổng quan', icon: House },
  { id: 'sessions', label: 'Buổi học', icon: CalendarDays },
  { id: 'members', label: 'Thành viên', icon: Users },
] as const
type Tab = (typeof tabs)[number]['id']

type Detail = { title: string; copy: string }
const lessonWeekday = new Intl.DateTimeFormat('vi-VN', { weekday: 'short', timeZone: CENTER_TIME_ZONE })
const shiftLabels = { morning: 'Ca sáng', afternoon: 'Ca chiều', evening: 'Ca tối' }

function CardHeading({ title, icon: Icon, children }: { title: string; icon: typeof House; children?: ReactNode }) {
  return <div className={styles.cardHead}><h2 className={styles.sectionTitle}><Icon className={styles.icon} aria-hidden="true" />{title}</h2>{children}</div>
}

function revealTab(button?: HTMLButtonElement) {
  const tabList = button?.parentElement
  if (!button || !tabList) return
  const tabBounds = button.getBoundingClientRect()
  const listBounds = tabList.getBoundingClientRect()
  if (tabBounds.left < listBounds.left) tabList.scrollLeft += tabBounds.left - listBounds.left
  if (tabBounds.right > listBounds.right) tabList.scrollLeft += tabBounds.right - listBounds.right
}

export function StudentDashboardPage() {
  const phone = usePhone()
  const [tab, setTab] = useState<Tab>('overview')
  const [detail, setDetail] = useState<Detail>()
  const dialog = useRef<HTMLDialogElement>(null)
  const tabButtons = useRef<Partial<Record<Tab, HTMLButtonElement>>>({})
  const { current, attendanceTotals, loadFailed, message, saving, refreshing, checkIn, retry } = useStudentAttendance(true)
  const live = useLiveRevision(true, 'classes', 'roster')
  const [rosterFailed, setRosterFailed] = useState(false)
  const [rosterRevision, setRosterRevision] = useState(0)
  const [roster, setRoster] = useState<StudentClassRoster | null>()
  const teacherName = roster?.teacher_name
  const studentCount = roster?.names.length
  const attendance = attendanceTotals
  const recorded = attendance && attendance !== 'failed' ? attendance.present + attendance.absent : 0
  const lesson = current?.lesson
  const ongoing = lesson && current && parseCenterDateTime(lesson.starts_at) <= parseCenterDateTime(current.server_now)
    && parseCenterDateTime(current.server_now) < parseCenterDateTime(lesson.ends_at)
  const lessonDate = lesson ? lesson.starts_at.slice(0, 10).split('-').slice(1).reverse() : []
  const lessonTime = lesson ? formatLocalTimeRange(lesson.starts_at, lesson.ends_at) : ''
  const checkInActions = lesson ? (
    <StudentSelfAttendance lesson={lesson} saving={saving} refreshing={refreshing} onCheckIn={() => void checkIn()} onRefresh={retry} />
  ) : null
  const lessonLoadStatus = loadFailed ? <p role="status">Không tải được buổi học. <RetryButton onClick={retry} /></p>
    : current ? <p>Chưa có buổi học sắp tới.</p> : <p role="status">Đang tải buổi học…</p>

  useEffect(() => {
    let request: AbortController | undefined
    async function refresh() {
      if (document.hidden || request) return
      const controller = new AbortController()
      request = controller
      try {
        const data = await getStudentClassMembers(controller.signal)
        if (!controller.signal.aborted) {
          setRoster(data)
          setRosterFailed(false)
        }
      } catch {
        if (!controller.signal.aborted) {
          setRoster(undefined)
          setRosterFailed(true)
        }
      } finally {
        if (request === controller) request = undefined
      }
    }
    function reconnect() {
      request?.abort()
      request = undefined
      void refresh()
    }
    void refresh()
    window.addEventListener('online', reconnect)
    document.addEventListener('visibilitychange', refresh)
    const timer = window.setInterval(refresh, 90_000)
    return () => {
      request?.abort()
      window.removeEventListener('online', reconnect)
      document.removeEventListener('visibilitychange', refresh)
      window.clearInterval(timer)
    }
  }, [rosterRevision, live])

  useEffect(() => {
    function selectLinkedTab() {
      const [panel] = window.location.hash.slice(1).split('/')
      const panelId = panel === 'attendance' ? 'sessions'
        : panel === 'homework' || panel === 'materials' ? 'overview'
        : panel
      const linked = tabs.find(item => item.id === panelId)
      if (linked) {
        setTab(linked.id)
        revealTab(tabButtons.current[linked.id])
      }
    }
    selectLinkedTab()
    window.addEventListener('hashchange', selectLinkedTab)
    return () => window.removeEventListener('hashchange', selectLinkedTab)
  }, [])

  function selectTab(next: Tab, focus = false) {
    setTab(next)
    window.history.replaceState(null, '', '#' + next)
    revealTab(tabButtons.current[next])
    if (focus) tabButtons.current[next]?.focus({ preventScroll: true })
  }

  function handleTabKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const positions: Record<string, number> = {
      ArrowLeft: (index + tabs.length - 1) % tabs.length,
      ArrowRight: (index + 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }
    const position = positions[event.key]
    if (position === undefined) return
    event.preventDefault()
    selectTab(tabs[position].id, true)
  }

  function openDetails(item: Detail) {
    setDetail(item)
    dialog.current?.showModal()
  }

  return (
    <div className={styles.classroom}>
      <StudentPageBanner className={styles.hero} title={roster?.class_name ?? 'Trang chủ học sinh'} phoneNote={teacherName ? 'GV: ' + teacherName : undefined} icon={<Calculator />}>
        {studentCount !== undefined && <div className={styles.heroMeta}>
          {teacherName && <><span>GV: {teacherName}</span><span className={styles.heroSeparator} aria-hidden="true" /></>}
          <span><Users className={styles.icon} aria-hidden="true" />{studentCount} học sinh</span>
        </div>}
      </StudentPageBanner>

      <div className={styles.tabs} role="tablist" aria-label="Mục trên trang chủ học sinh">
        {tabs.map(({ id, label, icon: Icon }, index) => (
          <button
            key={id} type="button" role="tab" id={'tab-' + id} aria-controls={'panel-' + id}
            aria-selected={tab === id} tabIndex={tab === id ? 0 : -1}
            ref={button => { if (button) tabButtons.current[id] = button }}
            onClick={() => selectTab(id)} onKeyDown={event => handleTabKey(event, index)}
          ><Icon className={styles.icon} aria-hidden="true" />{label}</button>
        ))}
      </div>

      {tabs.map(({ id, icon }) => (
        <section key={id} role="tabpanel" id={'panel-' + id} aria-labelledby={'tab-' + id}
          className={id === 'members' ? styles.tabPanel + ' ' + styles.membersPanel : styles.tabPanel}
          hidden={tab !== id} tabIndex={tab === id ? 0 : -1}
        >
          {tab === id && (id === 'overview' ? phone ? (
            <StudentPhoneHome current={current} ongoing={Boolean(ongoing)} attendance={attendance} loadFailed={loadFailed} message={message}
              saving={saving} refreshing={refreshing} onCheckIn={() => void checkIn()} onRefresh={retry} onDocumentDetails={openDetails} />
          ) : (
            <div className={styles.overviewGrid} data-live>
              <article className={styles.card + ' ' + styles.lessonCard}>
                <CardHeading title={ongoing ? 'Đang học' : 'Buổi học sắp tới'} icon={CalendarDays}>
                  <button className={styles.textLink} type="button" onClick={() => selectTab('sessions', true)}>
                    Chi tiết <ArrowRight className={styles.icon} aria-hidden="true" />
                  </button>
                </CardHeading>
                  <div className={styles.lesson}>
                    {lesson ? <>
                      <div className={styles.dateTile}><span>{lessonWeekday.format(parseCenterDateTime(lesson.starts_at))}</span><strong>{lessonDate.join('/')}</strong></div>
                      <div className={styles.lessonBody}>
                        <h3>{lesson.topic}</h3>
                        <div className={styles.lessonMeta}>
                          {lesson.class_name && <span>{lesson.class_name}</span>}
                          <span><Clock className={styles.icon} aria-hidden="true" />{lessonTime}</span>
                          <span className={styles.pill + ' ' + styles.blue}>{shiftLabels[getSessionShift(lesson.starts_at)]}</span>
                        </div>
                      </div>
                      <div className={styles.lessonActions}>{checkInActions}</div>
                    </> : lessonLoadStatus}
                  </div>
                  {message && <p className={styles.checkInMessage} role="alert">{message}</p>}
              </article>

              <article className={styles.card + ' ' + styles.attendanceCard}>
                <CardHeading title="Chuyên cần" icon={ChartNoAxesColumnIncreasing}>
                </CardHeading>
                {!attendance ? <p role="status">Đang tải chuyên cần…</p>
                  : attendance === 'failed' ? <p role="status">Không tải được chuyên cần.</p>
                  : !recorded ? <p>Chưa có kết quả điểm danh.</p> : <StudentAttendanceChart totals={attendance} />}
              </article>

              <StudentDashboardResources onDocumentDetails={openDetails} />
              <StudentHomeNotices />
            </div>
          ) : id === 'members' ? phone ? (
            <StudentPhoneMembers roster={roster} loadFailed={rosterFailed} onRetry={() => setRosterRevision(value => value + 1)} />
          ) : (
            <StudentClassMembers roster={roster} loadFailed={rosterFailed}
              onRetry={() => setRosterRevision(value => value + 1)} />
          ) : phone && current ? (
            <StudentPhoneSessions current={current} ongoing={Boolean(ongoing)} message={message} saving={saving} refreshing={refreshing}
              onCheckIn={() => void checkIn()} onRefresh={retry} onDocumentDetails={openDetails} />
          ) : (
            <div className={styles.sessionsPanel}>
              <CardHeading title="Buổi học" icon={icon}>
                <Link className={styles.textLink} href="/student-schedule">
                  Xem lịch lớp <ArrowRight className={styles.icon} aria-hidden="true" />
                </Link>
              </CardHeading>
              {message && <p className={styles.checkInMessage} role="alert">{message}</p>}
              {!lesson && lessonLoadStatus}
              {current && <StudentClassSessions current={current} actions={checkInActions} onDocumentDetails={openDetails} />}
              <StudentScoreForms visible={tab === 'sessions'} />
            </div>
          ))}
        </section>
      ))}

      <dialog ref={dialog} className={styles.detailDialog} aria-labelledby="student-detail-title">
        <DialogHead icon={Info} title={detail?.title} id="student-detail-title" flush />
        <p>{detail?.copy}</p>
      </dialog>
    </div>
  )
}
