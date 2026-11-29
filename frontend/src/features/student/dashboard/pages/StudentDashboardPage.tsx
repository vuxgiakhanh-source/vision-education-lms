'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import type { CSSProperties, KeyboardEvent, ReactNode } from 'react'
import {
  Activity, ArrowLeftRight, ArrowRight, Bell, Calculator, CalendarDays,
  ChartNoAxesColumnIncreasing, ChevronDown, ClipboardList, Clock, Download,
  Ellipsis, FileText, Folder, House, MapPin, PencilLine, SquareCheck, Users, X,
} from 'lucide-react'
import { StudentDashboardLayout } from '../../../../components/layout/student/StudentDashboardLayout'
import { StudentPageBanner } from '../../../../components/layout/student/StudentPageBanner'
import { classroom, documents, homework, lesson } from '../mock/studentClassroomMock'
import styles from './StudentDashboardPage.module.css'

const tabs = [
  { id: 'overview', label: 'Tổng quan', icon: House },
  { id: 'sessions', label: 'Buổi học', icon: CalendarDays },
  { id: 'homework', label: 'Bài tập', icon: ClipboardList },
  { id: 'materials', label: 'Tài liệu', icon: Folder },
  { id: 'attendance', label: 'Điểm danh', icon: SquareCheck },
  { id: 'members', label: 'Thành viên', icon: Users },
] as const
type Tab = (typeof tabs)[number]['id']

type Detail = { title: string; copy: string; note?: string }
const homeworkDetails = homework.map(item => ({ title: item.title, copy: item.subtitle + ' · Hạn nộp ' + item.due + '.' }))
const documentDetails = documents.map(item => ({ title: item.title, copy: item.note, note: item.note }))

const activity = [
  { icon: FileText, title: 'GV đăng tài liệu mới', text: documents[2].title, time: 'Hôm qua, 20:14', detail: documentDetails[2] },
  { icon: PencilLine, title: 'Giao bài tập', text: homework[1].title, time: 'Hôm qua, 14:02', detail: homeworkDetails[1] },
  { icon: Bell, title: 'Nhắc nhở', text: 'Hạn nộp Bài tập Chương 1 vào 24/11', time: '19/11, 08:30', detail: homeworkDetails[0], warning: true },
]

const pastLessons = [
  { title: 'Tuần 16 · Khảo sát hàm số', date: '14/11', attendance: 'Có mặt' },
  { title: 'Tuần 15 · Tính đơn điệu của hàm số', date: '07/11', attendance: 'Xin phép' },
  { title: 'Tuần 14 · Cực trị của hàm số', date: '31/10', attendance: 'Vắng' },
]
const terms = [
  { present: 23, excused: 1, absent: 1 },
  { present: 16, excused: 1, absent: 1 },
]

function CardHeading({ title, icon: Icon, children }: { title: string; icon: typeof House; children?: ReactNode }) {
  return <div className={styles.cardHead}><h2><Icon className={styles.icon} aria-hidden="true" />{title}</h2>{children}</div>
}

export function StudentDashboardPreview() {
  return <StudentDashboardLayout user={{ name: 'Cố Định' }} dashboard><StudentDashboardPage /></StudentDashboardLayout>
}

export function StudentDashboardPage() {
  const [tab, setTab] = useState<Tab>('overview')
  const [term, setTerm] = useState(0)
  const [checked, setChecked] = useState<boolean[]>([])
  const [detail, setDetail] = useState<Detail>()
  const dialog = useRef<HTMLDialogElement>(null)
  const tabButtons = useRef<Partial<Record<Tab, HTMLButtonElement>>>({})
  const attendance = terms[term]
  const percentage = Math.round(100 * attendance.present / (attendance.present + attendance.excused + attendance.absent))

  useEffect(() => {
    function selectLinkedTab() {
      const linked = tabs.find(item => item.id === window.location.hash.slice(1))
      if (linked) setTab(linked.id)
    }
    selectLinkedTab()
    window.addEventListener('hashchange', selectLinkedTab)
    return () => window.removeEventListener('hashchange', selectLinkedTab)
  }, [])

  function selectTab(next: Tab, focus = false) {
    setTab(next)
    window.history.replaceState(null, '', '#' + next)
    tabButtons.current[next]?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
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

  const homeworkList = (
    <ul className={styles.itemList}>
      {homework.map((item, index) => (
        <li key={item.title} className={styles.itemRow + ' ' + styles.task} data-tone={item.tone}>
          <input
            type="checkbox" aria-label={'Đánh dấu ' + item.title} checked={Boolean(checked[index])}
            onChange={event => {
              const value = event.target.checked
              setChecked(previous => homework.map((_, itemIndex) => itemIndex === index ? value : Boolean(previous[itemIndex])))
            }}
          />
          <div className={styles.itemSummary}>
            <button type="button" className={styles.itemName} onClick={() => openDetails(homeworkDetails[index])}>{item.title}</button>
            <p>{item.subtitle}</p>
          </div>
          <span className={styles.itemDate}><CalendarDays className={styles.icon} aria-hidden="true" />{item.due}</span>
          <span className={[styles.pill, styles.taskStatus, styles[checked[index] ? 'green' : item.tone]].join(' ')}>{checked[index] ? 'Đã đánh dấu' : item.status}</span>
          <button type="button" className={styles.smallButton} aria-label={'Chi tiết ' + item.title} onClick={() => openDetails(homeworkDetails[index])}><Ellipsis className={styles.icon} aria-hidden="true" /></button>
        </li>
      ))}
    </ul>
  )

  const documentList = (
    <ul className={styles.itemList}>
      {documents.map((item, index) => (
        <li key={item.title} className={styles.itemRow + ' ' + styles.document}>
          <span className={[styles.fileType, styles[item.type.toLowerCase()]].filter(Boolean).join(' ')} aria-hidden="true"><span>{item.type}</span></span>
          <div className={styles.itemSummary}>
            <button type="button" className={styles.itemName} onClick={() => openDetails(documentDetails[index])}>{item.title}</button>
            <p>{item.meta}</p>
            {tab === 'materials' && 'practiceHref' in item && (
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
      <StudentPageBanner className={styles.hero} title={classroom.name} icon={<Calculator />}>
        <div className={styles.heroMeta}><span>GV: {classroom.teacher}</span><span className={styles.heroSeparator} /><span><Users className={styles.icon} aria-hidden="true" />{classroom.studentCount} học sinh</span></div>
      </StudentPageBanner>

      <div className={styles.tabs} role="tablist" aria-label={'Mục trong lớp ' + classroom.name}>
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
        <section key={id} role="tabpanel" id={'panel-' + id} aria-labelledby={'tab-' + id} hidden={tab !== id} tabIndex={tab === id ? 0 : -1}>
          {tab === id && (id === 'overview' ? (
            <div className={styles.overviewGrid}>
              <article className={styles.card + ' ' + styles.lessonCard}>
                <CardHeading title="Buổi học sắp tới" icon={CalendarDays}>
                  <Link className={styles.textLink} href="/student-schedule">Xem lịch lớp <ArrowRight className={styles.icon} aria-hidden="true" /></Link>
                </CardHeading>
                <div className={styles.lesson}>
                  <div className={styles.dateTile}><span>{lesson.day}</span><strong>{lesson.date}</strong></div>
                  <div className={styles.lessonBody}>
                    <h3>{lesson.title}</h3>
                    <div className={styles.lessonMeta}>
                      <span><Clock className={styles.icon} aria-hidden="true" />{lesson.time}</span>
                      <span><MapPin className={styles.icon} aria-hidden="true" />{lesson.room}</span>
                      <span className={styles.pill + ' ' + styles.blue}>{lesson.shift}</span>
                    </div>
                  </div>
                  <Link className={styles.primary + ' ' + styles.change} href="/student-schedule"><ArrowLeftRight className={styles.icon} aria-hidden="true" />Đổi lịch</Link>
                </div>
              </article>

              <article className={styles.card + ' ' + styles.attendanceCard}>
                <CardHeading title="Chuyên cần" icon={ChartNoAxesColumnIncreasing}>
                  <label className={styles.selectWrap}>
                    <select aria-label="Chọn học kỳ" value={term} onChange={event => setTerm(Number(event.target.value))}>
                      <option value={0}>Học kỳ 1</option><option value={1}>Học kỳ 2</option>
                    </select>
                    <ChevronDown className={styles.icon} aria-hidden="true" />
                  </label>
                </CardHeading>
                <div className={styles.attendanceBody}>
                  <div className={styles.ring} role="img" aria-label={percentage + '% có mặt'} style={{ '--part': percentage + '%' } as CSSProperties}>
                    <div className={styles.ringCopy}><strong>{percentage}%</strong><span>Có mặt</span></div>
                  </div>
                  <ul className={styles.legend}>
                    <li><i className={styles.marker + ' ' + styles.present} />Có mặt: <span>{attendance.present} buổi</span></li>
                    <li><i className={styles.marker + ' ' + styles.excused} />Xin phép: <span>{attendance.excused} buổi</span></li>
                    <li><i className={styles.marker + ' ' + styles.absent} />Vắng: <span>{attendance.absent} buổi</span></li>
                  </ul>
                </div>
              </article>

              <article className={styles.card + ' ' + styles.homeworkCard}>
                <CardHeading title="Bài tập trong lớp" icon={ClipboardList}>
                  <button className={styles.textLink} type="button" onClick={() => selectTab('homework', true)}>Xem tất cả <ArrowRight className={styles.icon} aria-hidden="true" /></button>
                </CardHeading>
                {homeworkList}
              </article>
              <article className={styles.card + ' ' + styles.materialsCard}>
                <CardHeading title="Tài liệu lớp học" icon={Folder}>
                  <button className={styles.textLink} type="button" onClick={() => selectTab('materials', true)}>Xem tất cả <ArrowRight className={styles.icon} aria-hidden="true" /></button>
                </CardHeading>
                {documentList}
              </article>
              <aside className={styles.card + ' ' + styles.activityCard}>
                <CardHeading title="Hoạt động gần đây" icon={Activity} />
                <ol className={styles.activityList}>
                  {activity.map(({ icon: Icon, title, text, time, detail: item, warning }) => (
                    <li key={title} className={warning ? styles.activityWarn : undefined}>
                      <span className={styles.activityIcon}><Icon className={styles.icon} aria-hidden="true" /></span>
                      <div><button className={styles.activityTitle} type="button" onClick={() => openDetails(item)}>{title}</button><p>{text}</p><time>{time}</time></div>
                    </li>
                  ))}
                </ol>
              </aside>
            </div>
          ) : (
            <div className={styles.card + ' ' + styles.detailCard}>
              <CardHeading title={{ homework: 'Bài tập trong lớp', materials: 'Tài liệu lớp học', attendance: 'Lịch sử chuyên cần', members: 'Thành viên lớp', sessions: 'Buổi học' }[id]} icon={icon} />
              {id === 'homework' && homeworkList}
              {id === 'materials' && documentList}
              {id === 'sessions' && (
                <ul className={styles.detailList}>
                  <li><div><strong>Tuần 17 · {lesson.title}</strong><p>{lesson.date} · {lesson.time} · {lesson.room}</p></div><Link className={styles.primary} href="/student-schedule"><ArrowLeftRight className={styles.icon} aria-hidden="true" />Đổi lịch</Link></li>
                  {pastLessons.slice(0, 2).map(item => <li key={item.title}><div><strong>{item.title}</strong><p>{item.date} · {lesson.time} · {lesson.room}</p></div><span className={styles.pill + ' ' + styles.green}>Đã học</span></li>)}
                </ul>
              )}
              {id === 'attendance' && (
                <ul className={styles.detailList}>
                  {pastLessons.map((item, index) => <li key={item.title}><div><strong>{item.title}</strong><p>{item.date} · {classroom.name}</p></div><span className={styles.pill + ' ' + styles[(['green', 'amber', 'red'] as const)[index]]}>{item.attendance}</span></li>)}
                </ul>
              )}
              {id === 'members' && (
                <ul className={styles.detailList}>
                  <li><strong>{classroom.teacher}</strong><span className={styles.pill + ' ' + styles.blue}>Giáo viên</span></li>
                  <li><strong>Cố Định</strong><span className={styles.pill + ' ' + styles.neutral}>Học sinh</span></li>
                </ul>
              )}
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
