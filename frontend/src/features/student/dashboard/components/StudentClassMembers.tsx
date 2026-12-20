import { useLiveRevision } from '../../../../lib/useLiveRevision'
import { ChevronDown, ChevronUp, ChevronsUpDown, GraduationCap, Search, Users } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { searchText } from '../../../../lib/text'
import { classroom, studentNames } from '../mock/studentClassroomMock'
import { getStudentClassMembers, type StudentClassRoster } from '../services/studentClassService'
import dashboardStyles from '../StudentDashboard.module.css'
import styles from './StudentClassMembers.module.css'

const vietnameseNames = new Intl.Collator('vi')
const demoRoster: StudentClassRoster = { class_name: classroom.name, names: studentNames, my_index: null }
const previewStaff = [
  { name: classroom.teacher, role: 'Giáo viên phụ trách', tone: 'teacher' },
  { name: classroom.assistant, role: 'Trợ giảng', tone: 'assistant' },
]

function nameInitials(name: string) {
  const words = name.trim().split(/\s+/)
  return ((words[0][0] ?? '') + (words.at(-1)?.[0] ?? '')).toLocaleUpperCase('vi')
}

export function StudentClassMembers({ active, preview }: { active: boolean; preview: boolean }) {
  const [roster, setRoster] = useState<StudentClassRoster | null>()
  const [loadFailed, setLoadFailed] = useState(false)
  const [revision, setRevision] = useState(0)
  const live = useLiveRevision(active && !preview, 'classes', 'roster')
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<'ascending' | 'descending'>()
  const rosterScroll = useRef<HTMLTableSectionElement>(null)
  useEffect(() => {
    if (!active || preview) return
    let request: AbortController | undefined
    async function refresh() {
      if (document.hidden || request) return
      const controller = new AbortController()
      request = controller
      try {
        const data = await getStudentClassMembers(controller.signal)
        if (!controller.signal.aborted) {
          setRoster(data)
          setLoadFailed(false)
        }
      } catch {
        if (!controller.signal.aborted) {
          setRoster(undefined)
          setLoadFailed(true)
        }
      } finally {
        request = undefined
      }
    }
    void refresh()
    document.addEventListener('visibilitychange', refresh)
    const timer = window.setInterval(refresh, 90_000)
    return () => {
      request?.abort()
      document.removeEventListener('visibilitychange', refresh)
      window.clearInterval(timer)
    }
  }, [active, preview, revision, live])

  const current = preview ? demoRoster : roster
  const staff = preview ? previewStaff : current?.teacher_name
    ? [{ name: current.teacher_name, role: 'Giáo viên phụ trách', tone: 'teacher' }]
    : []
  const normalizedQuery = searchText(query)
  const results = (current?.names ?? []).map((name, index) => ({
    id: index,
    name,
    givenName: name.trim().split(/\s+/).at(-1) ?? '',
  })).filter(student => searchText(student.name).includes(normalizedQuery))

  if (sort) {
    const direction = sort === 'ascending' ? 1 : -1
    results.sort((a, b) => direction * (
      vietnameseNames.compare(a.givenName, b.givenName) || vietnameseNames.compare(a.name, b.name)
    ))
  }

  const SortIcon = sort === 'ascending' ? ChevronUp : sort === 'descending' ? ChevronDown : ChevronsUpDown
  const resultText = normalizedQuery
    ? `${results.length} / ${current?.names.length ?? 0} học sinh`
    : `${current?.names.length ?? 0} học sinh`

  return (
    <div className={styles.members}>
      <section className={styles.panel + ' ' + styles.roster} aria-labelledby="student-roster-title">
        <div className={styles.toolbar}>
          <div>
            <h2 id="student-roster-title" className={dashboardStyles.sectionTitle}>
              <Users className={dashboardStyles.icon} aria-hidden="true" />Danh sách học sinh
            </h2>
            {current && <p className={styles.studentCount} role="status">
              {current.class_name} · {resultText}
              {sort && <span className="sr-only">{sort === 'ascending' ? ', tên từ A đến Z' : ', tên từ Z đến A'}</span>}
            </p>}
          </div>
          <label className={styles.search}>
            <Search aria-hidden="true" />
            <input type="search" aria-label="Tìm học sinh" placeholder="Tìm học sinh…" value={query} disabled={!current}
              onChange={event => {
                setQuery(event.target.value)
                rosterScroll.current?.scrollTo({ top: 0 })
              }}
            />
          </label>
        </div>
        <table role="table" aria-labelledby="student-roster-title">
          <thead role="rowgroup">
            <tr role="row">
              <th scope="col">STT</th>
              <th scope="col" className={styles.sortHeading} aria-sort={sort}>
                <button type="button" aria-description="Sắp xếp theo tên"
                  onClick={() => {
                    setSort(previous => previous === 'ascending' ? 'descending' : 'ascending')
                    rosterScroll.current?.scrollTo({ top: 0 })
                  }}
                >
                  Họ và tên <SortIcon aria-hidden="true" />
                </button>
              </th>
            </tr>
          </thead>
          <tbody ref={rosterScroll} className={styles.rosterScroll} tabIndex={0} role="rowgroup" aria-label="Các dòng học sinh">
            {results.map((student, index) => (
              <tr key={student.id} role="row">
                <td>{index + 1}</td>
                <th scope="row">
                  <span className={styles.studentName}>
                    <span className={styles.initials} aria-hidden="true">{nameInitials(student.name)}</span>
                    <span>{student.name}{student.id === current?.my_index && <strong className="text-[#075dc6]"> (Bạn)</strong>}</span>
                  </span>
                </th>
              </tr>
            ))}
            {results.length === 0 && (
              <tr role="row"><td colSpan={2} className={styles.empty}>{loadFailed ?
                <span role="alert">Không tải được thành viên.{' '}<button className="underline" type="button"
                  onClick={() => setRevision(value => value + 1)}>Thử lại</button></span>
                : current === undefined ? <span role="status">Đang tải thành viên…</span>
                : current === null ? 'Em chưa có lớp hiện tại.' : 'Không tìm thấy học sinh phù hợp.'}</td></tr>
            )}
          </tbody>
        </table>
      </section>

      {staff.length > 0 && <section className={`${styles.panel} ${styles.staffPanel}`} aria-labelledby="student-staff-title">
        <h2 id="student-staff-title" className={dashboardStyles.sectionTitle}>
          <GraduationCap className={dashboardStyles.icon} aria-hidden="true" />{preview ? 'Giáo viên & trợ giảng' : 'Giáo viên phụ trách'}
        </h2>
        <ul className={styles.staffList}>
          {staff.map(({ name, role, tone }) => (
            <li key={role} className={styles.staffMember} data-tone={tone}>
              <span className={styles.staffAvatar} aria-hidden="true">{nameInitials(name)}</span>
              <div><strong>{name}</strong><p>{role}</p></div>
            </li>
          ))}
        </ul>
      </section>}
    </div>
  )
}
