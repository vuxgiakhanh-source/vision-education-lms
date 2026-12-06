import { ChevronDown, ChevronUp, ChevronsUpDown, GraduationCap, Search, Users } from 'lucide-react'
import { useRef, useState } from 'react'
import { searchText } from '../../../../lib/text'
import { classroom, studentNames } from '../mock/studentClassroomMock'
import dashboardStyles from '../pages/StudentDashboardPage.module.css'
import styles from './StudentClassMembers.module.css'

const vietnameseNames = new Intl.Collator('vi')
const students = studentNames.map((name, index) => ({
  id: index + 1,
  name,
  givenName: name.slice(name.lastIndexOf(' ') + 1),
  searchName: searchText(name),
}))
const staff = [
  { name: classroom.teacher, role: 'Giáo viên phụ trách', tone: 'teacher' },
  { name: classroom.assistant, role: 'Trợ giảng', tone: 'assistant' },
]

function nameInitials(name: string) {
  const words = name.split(' ')
  return (words[0][0] + words[words.length - 1][0]).toLocaleUpperCase('vi')
}

export function StudentClassMembers() {
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<'ascending' | 'descending'>()
  const rosterScroll = useRef<HTMLTableSectionElement>(null)
  const normalizedQuery = searchText(query)
  const results = students.filter(student => student.searchName.includes(normalizedQuery))

  if (sort) {
    const direction = sort === 'ascending' ? 1 : -1
    results.sort((a, b) => direction * (
      vietnameseNames.compare(a.givenName, b.givenName) || vietnameseNames.compare(a.name, b.name)
    ))
  }

  const SortIcon = sort === 'ascending' ? ChevronUp : sort === 'descending' ? ChevronDown : ChevronsUpDown
  const resultText = normalizedQuery
    ? `${results.length} / ${classroom.studentCount} học sinh`
    : `${classroom.studentCount} học sinh`

  return (
    <div className={styles.members}>
      <section className={styles.panel + ' ' + styles.roster} aria-labelledby="student-roster-title">
        <div className={styles.toolbar}>
          <div>
            <h2 id="student-roster-title" className={dashboardStyles.sectionTitle}>
              <Users className={dashboardStyles.icon} aria-hidden="true" />Danh sách học sinh
            </h2>
            <p className={styles.studentCount} role="status">
              {resultText}
              {sort && <span className="sr-only">{sort === 'ascending' ? ', tên từ A đến Z' : ', tên từ Z đến A'}</span>}
            </p>
          </div>
          <label className={styles.search}>
            <Search aria-hidden="true" />
            <input type="search" aria-label="Tìm học sinh" placeholder="Tìm học sinh…" value={query}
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
                    <span>{student.name}</span>
                  </span>
                </th>
              </tr>
            ))}
            {results.length === 0 && (
              <tr role="row"><td colSpan={2} className={styles.empty}>Không tìm thấy học sinh phù hợp.</td></tr>
            )}
          </tbody>
        </table>
      </section>

      <section className={`${styles.panel} ${styles.staffPanel}`} aria-labelledby="student-staff-title">
        <h2 id="student-staff-title" className={dashboardStyles.sectionTitle}>
          <GraduationCap className={dashboardStyles.icon} aria-hidden="true" />Giáo viên & trợ giảng
        </h2>
        <ul className={styles.staffList}>
          {staff.map(({ name, role, tone }) => (
            <li key={role} className={styles.staffMember} data-tone={tone}>
              <span className={styles.staffAvatar} aria-hidden="true">{nameInitials(name)}</span>
              <div><strong>{name}</strong><p>{role}</p></div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
