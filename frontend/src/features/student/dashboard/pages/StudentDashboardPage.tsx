'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import type { CSSProperties, KeyboardEvent, ReactNode } from 'react'
import {
  Activity, ArrowLeftRight, ArrowRight, Bell, Calculator, CalendarDays,
  ChartNoAxesColumnIncreasing, ChevronDown, ClipboardList, Clock, Download,
  Ellipsis, FileText, Folder, House, PencilLine, Users, X,
} from 'lucide-react'
import { StudentDashboardLayout } from '../../../../components/layout/student/StudentDashboardLayout'
import { StudentPageBanner } from '../../../../components/layout/student/StudentPageBanner'
import { StudentClassMembers } from '../components/StudentClassMembers'
import { StudentDashboardResources } from '../components/StudentDashboardResources'
import { StudentSelfAttendance } from '../components/StudentSelfAttendance'
import { useStudentAttendance } from '../components/useStudentAttendance'
import { getStudentAttendanceTotals, type StudentAttendanceTotals } from '../services/studentAttendanceService'
import { StudentScoreForms } from '../components/StudentScoreForms'
import { dashboardHeader, classroom, classSessions, documents, homework, upcomingClassSession, weeklyHomeworkPanel } from '../mock/studentClassroomMock'
import { CENTER_TIME_ZONE, formatLocalTimeRange, getSessionShift, parseCenterDateTime } from '../../../../lib/date'
import styles from '../StudentDashboard.module.css'

const tabs = [
  { id: 'overview', label: 'Tổng quan', icon: House },
  { id: 'sessions', label: 'Buổi học', icon: CalendarDays },
  { id: 'members', label: 'Thành viên', icon: Users },
] as const
type Tab = (typeof tabs)[number]['id']

type Detail = { title: string; copy: string; note?: string }
const homeworkDetails = homework.map(item => ({ title: item.title, copy: item.subtitle + ' · Hạn làm ' + item.due + '.' }))
const documentDetails = documents.map(item => ({ title: item.title, copy: item.note, note: item.note }))
const classWeeks = [...new Set([...classSessions, ...homework].map(item => item.week))].sort((a, b) => b - a)
const attendanceTotalsInterval = 30_000

const activity = [
  { icon: FileText, title: 'GV đăng tài liệu mới', text: documents[2].title, time: 'Hôm qua, 20:14', detail: documentDetails[2] },
  { icon: PencilLine, title: 'Giao bài tập', text: homework[1].title, time: 'Hôm qua, 14:02', detail: homeworkDetails[1] },
  { icon: Bell, title: 'Nhắc nhở', text: 'Hạn làm Bài tập Chương 1 vào 24/11', time: '19/11, 08:30', detail: homeworkDetails[0], warning: true },
]

const terms = [
  { present: 23, excused: 1, absent: 1 },
  { present: 16, excused: 1, absent: 1 },
]

const lessonWeekday = new Intl.DateTimeFormat('vi-VN', { weekday: 'short', timeZone: CENTER_TIME_ZONE })
const shiftLabels = { morning: 'Ca sáng', afternoon: 'Ca chiều', evening: 'Ca tối' }

function CardHeading({ title, icon: Icon, children }: { title: string; icon: typeof House; children?: ReactNode }) {
  return <div className={styles.cardHead}><h2 className={styles.sectionTitle}><Icon className={styles.icon} aria-hidden="true" />{title}</h2>{children}</div>
}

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

function SessionStatus({ upcoming }: { upcoming: boolean }) {
  return (
    <div className={styles.weekStatus}>
      <span className={styles.pill + ' ' + (upcoming ? styles.blue : styles.green)}>{upcoming ? 'Sắp tới' : 'Đã học'}</span>
      {upcoming && (
        <Link className={styles.textLink} href="/student-schedule">
          <ArrowLeftRight className={styles.icon} aria-hidden="true" />Đổi lịch
        </Link>
      )}
    </div>
  )
}

function revealTab(button?: HTMLButtonElement) {
  const tabList = button?.parentElement
  if (!button || !tabList) return
  const tabBounds = button.getBoundingClientRect()
  const listBounds = tabList.getBoundingClientRect()
  if (tabBounds.left < listBounds.left) tabList.scrollLeft += tabBounds.left - listBounds.left
  if (tabBounds.right > listBounds.right) tabList.scrollLeft += tabBounds.right - listBounds.right
}

export function StudentDashboardPreview() {
  return <StudentDashboardLayout headerData={dashboardHeader} user={{ name: 'Cố Định' }} dashboard><StudentDashboardPage preview /></StudentDashboardLayout>
}

export function StudentDashboardPage({ preview = false }: { preview?: boolean }) {
  const [tab, setTab] = useState<Tab>('overview')
  const [term, setTerm] = useState(0)
  const [detail, setDetail] = useState<Detail>()
  const [openResources, setOpenResources] = useState(() => new Set<string>())
  const dialog = useRef<HTMLDialogElement>(null)
  const linkedResourceTarget = useRef<HTMLElement>(null)
  const tabButtons = useRef<Partial<Record<Tab, HTMLButtonElement>>>({})
  const { current, loadFailed, message, saving, refreshing, checkIn, retry } = useStudentAttendance(!preview)
  const [attendanceTotals, setAttendanceTotals] = useState<StudentAttendanceTotals | 'failed'>()
  const attendance = preview ? terms[term] : attendanceTotals
  const recorded = attendance && attendance !== 'failed' ? attendance.present + attendance.absent + (preview ? terms[term].excused : 0) : 0
  const percentage = attendance && attendance !== 'failed' && recorded ? Math.round(100 * attendance.present / recorded) : 0
  const attendanceWindow = current ? Math.floor(parseCenterDateTime(current.server_now) / attendanceTotalsInterval) : null
  const lesson = current?.lesson
  const ongoing = lesson && current && parseCenterDateTime(lesson.starts_at) <= parseCenterDateTime(current.server_now)
    && parseCenterDateTime(current.server_now) < parseCenterDateTime(lesson.ends_at)
  const lessonDate = lesson ? lesson.starts_at.slice(0, 10).split('-').slice(1).reverse() : []
  const lessonTime = lesson ? formatLocalTimeRange(lesson.starts_at, lesson.ends_at) : ''
  const checkInActions = lesson ? (
    <StudentSelfAttendance lesson={lesson} saving={saving} refreshing={refreshing} onCheckIn={() => void checkIn()} onRefresh={retry} />
  ) : null
  const lessonLoadStatus = loadFailed ? <p role="status">Không tải được buổi học. <button type="button" className={styles.textLink} onClick={retry}>Thử lại</button></p>
    : current ? <p>Chưa có buổi học sắp tới.</p> : <p role="status">Đang tải buổi học…</p>

  useEffect(() => {
    if (preview) return
    const controller = new AbortController()
    void getStudentAttendanceTotals(controller.signal).then(totals => {
      if (!controller.signal.aborted) setAttendanceTotals(totals)
    }, () => {
      if (!controller.signal.aborted) setAttendanceTotals('failed')
    })
    return () => controller.abort()
  }, [preview, attendanceWindow, lesson?.id, lesson?.state])

  useEffect(() => {
    function selectLinkedTab() {
      const [panel] = window.location.hash.slice(1).split('/')
      const currentPanel = panel === 'materials' || panel === 'homework' ? 'sessions' : panel === 'attendance' ? 'overview' : panel
      const linked = tabs.find(item => item.id === currentPanel)
      if (linked) {
        setTab(linked.id)
        revealTab(tabButtons.current[linked.id])
      }
    }
    selectLinkedTab()
    window.addEventListener('hashchange', selectLinkedTab)
    return () => window.removeEventListener('hashchange', selectLinkedTab)
  }, [])

  useEffect(() => {
    if (tab !== 'sessions') return

    function revealLinkedSession() {
      const id = window.location.hash.slice(1)
      if (!id.startsWith('sessions/')) return
      const target = document.getElementById(id)
      if (!target) return
      const panel = target.closest<HTMLElement>('[data-week-resource-panel]')
      if (!panel?.hidden) {
        target.focus()
        return
      }
      linkedResourceTarget.current = target
      setOpenResources(previous => new Set(previous).add(panel.id))
    }

    revealLinkedSession()
    window.addEventListener('hashchange', revealLinkedSession)
    return () => window.removeEventListener('hashchange', revealLinkedSession)
  }, [tab])

  useEffect(() => {
    const target = linkedResourceTarget.current
    if (!target || target.closest('[hidden]')) return
    target.focus()
    linkedResourceTarget.current = null
  }, [openResources])

  function toggleResource(panelId: string) {
    setOpenResources(previous => {
      const next = new Set(previous)
      if (!next.delete(panelId)) next.add(panelId)
      return next
    })
  }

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

  const homeworkList = (week?: number) => (
    <ul className={styles.itemList} id={week === undefined ? undefined : weeklyHomeworkPanel(week)} tabIndex={week === undefined ? undefined : -1}>
      {homework.map((item, index) => (week === undefined || item.week === week) && (
        <li key={item.title} className={styles.itemRow + ' ' + styles.task}>
          <span className={styles.homeworkIcon} aria-hidden="true"><ClipboardList className={styles.icon} /></span>
          <div className={styles.itemSummary}>
            <p className={styles.homeworkTitle}>{item.title}</p>
            <p className={styles.homeworkMeta}><span>{item.subtitle}</span><span>Hạn làm {item.due}</span></p>
          </div>
          <button type="button" className={`${styles.textLink} ${styles.homeworkAction}`} aria-label={`Xem bài ${item.title}`} onClick={() => openDetails(homeworkDetails[index])}>
            Xem bài <ArrowRight className={styles.icon} aria-hidden="true" />
          </button>
        </li>
      ))}
    </ul>
  )

  const documentList = (sessionId?: string) => (
    <ul className={styles.itemList} id={sessionId && `sessions/${sessionId}/tai-lieu`} tabIndex={sessionId ? -1 : undefined}>
      {documents.map((item, index) => (!sessionId || item.sessionId === sessionId) && (
        <li key={item.title} className={styles.itemRow + ' ' + styles.document}>
          <span className={[styles.fileType, styles[item.type.toLowerCase()]].filter(Boolean).join(' ')} aria-hidden="true"><span>{item.type}</span></span>
          <div className={styles.itemSummary}>
            <button type="button" className={styles.itemName} onClick={() => openDetails(documentDetails[index])}>{item.title}</button>
            <p>{item.meta}</p>
            {sessionId && 'practiceHref' in item && (
              <Link className={styles.textLink} href={item.practiceHref}>
                Luyện đề Đạo hàm <ArrowRight className={styles.icon} aria-hidden="true" />
              </Link>
            )}
          </div>
          <button type="button" className={styles.smallButton} aria-label={'Mở tải xuống ' + item.title} onClick={() => openDetails(documentDetails[index])}><Download className={styles.icon} aria-hidden="true" /></button>
          <button type="button" className={styles.smallButton} aria-label={'Chi tiết ' + item.title} onClick={() => openDetails(documentDetails[index])}><Ellipsis className={styles.icon} aria-hidden="true" /></button>
        </li>
      ))}
    </ul>
  )

  return (
    <div className={styles.classroom}>
      <StudentPageBanner compact={!preview} className={styles.hero} title={preview ? classroom.name : 'Trang chủ học sinh'} icon={preview ? <Calculator /> : <House />}>
        {preview && <div className={styles.heroMeta}><span>GV: {classroom.teacher}</span><span className={styles.heroSeparator} /><span><Users className={styles.icon} aria-hidden="true" />{classroom.studentCount} học sinh</span></div>}
      </StudentPageBanner>

      <div className={styles.tabs} role="tablist" aria-label={preview ? 'Mục trong lớp ' + classroom.name : 'Mục trên trang chủ học sinh'}>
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
          {tab === id && (id === 'overview' ? (
            <div className={styles.overviewGrid} data-live={!preview || undefined}>
              <article className={styles.card + ' ' + styles.lessonCard}>
                <CardHeading title={ongoing ? 'Đang học' : 'Buổi học sắp tới'} icon={CalendarDays}>
                  <button className={styles.textLink} type="button" onClick={() => selectTab('sessions', true)}>
                    {preview ? 'Xem buổi học' : 'Chi tiết'} <ArrowRight className={styles.icon} aria-hidden="true" />
                  </button>
                </CardHeading>
                {preview ? <div className={styles.lesson}>
                  <div className={styles.dateTile}><span>{upcomingClassSession.day}</span><strong>{upcomingClassSession.date}</strong></div>
                  <div className={styles.lessonBody}>
                    <h3>{upcomingClassSession.title}</h3>
                    <div className={styles.lessonMeta}>
                      <span><Clock className={styles.icon} aria-hidden="true" />{upcomingClassSession.time}</span>
                      <span className={styles.pill + ' ' + styles.blue}>{upcomingClassSession.shift}</span>
                    </div>
                  </div>
                  <Link className={styles.primary + ' ' + styles.change} href="/student-schedule"><ArrowLeftRight className={styles.icon} aria-hidden="true" />Đổi lịch</Link>
                </div> : <>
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
                </>}
              </article>

              <article className={styles.card + ' ' + styles.attendanceCard}>
                <CardHeading title="Chuyên cần" icon={ChartNoAxesColumnIncreasing}>
                  {preview && <label className={styles.selectWrap}>
                    <select aria-label="Chọn học kỳ" value={term} onChange={event => setTerm(Number(event.target.value))}>
                      <option value={0}>Học kỳ 1</option><option value={1}>Học kỳ 2</option>
                    </select>
                    <ChevronDown className={styles.icon} aria-hidden="true" />
                  </label>}
                </CardHeading>
                {!attendance ? <p role="status">Đang tải chuyên cần…</p>
                  : attendance === 'failed' ? <p role="status">Không tải được chuyên cần.</p>
                  : !recorded ? <p>Chưa có kết quả điểm danh.</p> : <div className={styles.attendanceBody}>
                  <div className={styles.ring} role="img" aria-label={percentage + '% có mặt'} style={{ '--part': percentage + '%' } as CSSProperties}>
                    <div className={styles.ringCopy}><strong>{percentage}%</strong><span>Có mặt</span></div>
                  </div>
                  <ul className={styles.legend}>
                    <li><i className={styles.marker + ' ' + styles.present} />Có mặt: <span>{attendance.present} buổi</span></li>
                    {preview && <li><i className={styles.marker + ' ' + styles.excused} />Xin phép: <span>{terms[term].excused} buổi</span></li>}
                    <li><i className={styles.marker + ' ' + styles.absent} />Vắng: <span>{attendance.absent} buổi</span></li>
                  </ul>
                </div>}
              </article>

              {preview && <article className={styles.card + ' ' + styles.homeworkCard}>
                <CardHeading title="Bài tập trong lớp" icon={ClipboardList}>
                  <button className={styles.textLink} type="button" onClick={() => selectTab('sessions', true)}>Xem theo tuần <ArrowRight className={styles.icon} aria-hidden="true" /></button>
                </CardHeading>
                {homeworkList()}
              </article>}
              {preview ? <article className={styles.card + ' ' + styles.materialsCard}>
                <CardHeading title="Tài liệu trong lớp" icon={Folder}>
                  <button className={styles.textLink} type="button" onClick={() => selectTab('sessions', true)}>
                    Xem theo buổi <ArrowRight className={styles.icon} aria-hidden="true" />
                  </button>
                </CardHeading>
                {documentList()}
              </article> : <StudentDashboardResources />}
              {preview && <aside className={styles.card + ' ' + styles.activityCard}>
                <CardHeading title="Hoạt động gần đây" icon={Activity} />
                <ol className={styles.activityList}>
                  {activity.map(({ icon: Icon, title, text, time, detail: item, warning }) => (
                    <li key={title} className={warning ? styles.activityWarn : undefined}>
                      <span className={styles.activityIcon}><Icon className={styles.icon} aria-hidden="true" /></span>
                      <div><button className={styles.activityTitle} type="button" onClick={() => openDetails(item)}>{title}</button><p>{text}</p><time>{time}</time></div>
                    </li>
                  ))}
                </ol>
              </aside>}
            </div>
          ) : id === 'members' ? (
            <StudentClassMembers active={tab === 'members'} preview={preview} />
          ) : (
            <div className={styles.sessionsPanel}>
              <CardHeading title="Buổi học" icon={icon}>
                <Link className={styles.textLink} href="/student-schedule">
                  Xem lịch lớp <ArrowRight className={styles.icon} aria-hidden="true" />
                </Link>
              </CardHeading>
              {!preview && <Link className={styles.textLink} href="/student-materials">
                Mở kho tài liệu <ArrowRight className={styles.icon} aria-hidden="true" />
              </Link>}
              {!preview && <StudentScoreForms refreshKey={`${attendanceWindow}:${lesson?.id}:${lesson?.state}`} />}
              {!preview && message && <p className={styles.checkInMessage} role="alert">{message}</p>}
              {!preview && !lesson && lessonLoadStatus}
              <div className={styles.sessionList}>
                {lesson && <section className={styles.liveLessonRow} aria-labelledby="student-assigned-lesson" data-upcoming>
                  <div className={styles.weekTitle}>
                    <span className={styles.weekDate}><strong>{lessonDate[0]}</strong><span>Tháng {Number(lessonDate[1])}</span></span>
                  </div>
                  <div className={styles.weekSessions}>
                    <article className={styles.weekSession}>
                      <div>
                        <h4 id="student-assigned-lesson">{lesson.topic}</h4>
                        <div className={styles.lessonMeta}>
                          {lesson.class_name && <span>{lesson.class_name}</span>}
                          {lesson.teaching_week !== null && <span>Tuần {lesson.teaching_week}</span>}
                          <span>{lessonTime}</span>
                        </div>
                      </div>
                    </article>
                  </div>
                  <div className={styles.weekStatus + ' ' + styles.liveLessonActions}>{checkInActions}</div>
                </section>}
                {preview && classWeeks.map(week => {
                  const sessions = classSessions.filter(item => item.week === week)
                  const singleSession = sessions.length === 1 ? sessions[0] : undefined
                  const [day, month] = singleSession?.date.split('/') ?? []
                  const sessionsWithDocuments = sessions.filter(item => documents.some(document => document.sessionId === item.id))
                  const homeworkCount = homework.filter(item => item.week === week).length
                  const resources = [
                    ...(preview ? (sessionsWithDocuments.length > 0 ? sessionsWithDocuments.map(item => ({
                      panelId: `week-documents-${item.id}`,
                      title: singleSession ? 'Tài liệu' : `Tài liệu · ${item.title}`,
                      type: 'documents' as const,
                      content: documentList(item.id),
                    })) : [{
                      panelId: `week-${week}-documents`,
                      title: 'Tài liệu',
                      type: 'documents' as const,
                      content: <p className={styles.resourceEmpty}>Chưa có tài liệu.</p>,
                    }]) : []),
                    {
                      panelId: `week-${week}-homework`,
                      title: `Bài tập (${homeworkCount})`,
                      type: 'homework' as const,
                      content: homeworkCount > 0 ? homeworkList(week) : <p className={styles.resourceEmpty}>Chưa có bài tập.</p>,
                    },
                  ]
                  return (
                    <section key={week} aria-labelledby={`week-${week}`} data-upcoming={(preview && week === upcomingClassSession.week) || undefined}>
                      <h3 id={`week-${week}`} aria-label={singleSession ? `${day} tháng ${Number(month)}, Tuần ${week}` : undefined} className={styles.weekTitle}>
                        {singleSession ? (
                          <span className={styles.weekDate}>
                            <strong>{day}</strong><span>Tháng {Number(month)}</span>
                          </span>
                        ) : `Tuần ${week}`}
                      </h3>
                      {sessions.length > 0 && (
                        <div className={styles.weekSessions}>
                          {sessions.map(item => (
                            <article key={item.id} className={styles.weekSession} aria-labelledby={`sessions/${item.id}`}>
                              <div>
                                <h4 id={`sessions/${item.id}`} tabIndex={-1}>{item.title}</h4>
                                <div className={styles.lessonMeta}>
                                  <span>{singleSession ? `Tuần ${week}` : item.date}</span>
                                  <span aria-hidden="true">·</span>
                                  <span>{item.time}</span>
                                </div>
                              </div>
                              {!singleSession && <SessionStatus upcoming={preview && item.id === upcomingClassSession.id} />}
                            </article>
                          ))}
                        </div>
                      )}
                      <div className={styles.weekResources}>
                        {resources.map(resource => {
                          const { panelId, title, type } = resource
                          return (
                            <SessionResourceButton key={panelId} panelId={panelId} title={title} type={type}
                              expanded={openResources.has(panelId)} onToggle={() => toggleResource(panelId)}
                            />
                          )
                        })}
                      </div>
                      {singleSession && <SessionStatus upcoming={preview && singleSession.id === upcomingClassSession.id} />}
                      {resources.map(({ panelId, content }) => (
                        <div key={panelId} id={panelId} data-week-resource-panel className={styles.weekResourcePanel} hidden={!openResources.has(panelId)}>
                          {content}
                        </div>
                      ))}
                    </section>
                  )
                })}
              </div>
            </div>
          ))}
        </section>
      ))}

      <dialog ref={dialog} className={styles.detailDialog} aria-labelledby="student-detail-title">
        <div className={styles.dialogHead}>
          <h2 id="student-detail-title">{detail?.title}</h2>
          <form method="dialog"><button type="submit" className={styles.closeButton} aria-label="Đóng"><X className={styles.icon} aria-hidden="true" /></button></form>
        </div>
        <p>{detail?.copy}</p>
        {detail?.note && (
          <a className={styles.primary + ' ' + styles.dialogAction} download="ghi-chu-toan-12a.txt" href={'data:text/plain;charset=utf-8,' + encodeURIComponent(detail.title + '\n\n' + detail.note + '\n')}>Tải ghi chú mẫu</a>
        )}
      </dialog>
    </div>
  )
}
