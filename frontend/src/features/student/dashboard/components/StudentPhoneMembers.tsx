import { useState } from 'react'
import { GraduationCap, Search } from 'lucide-react'
import { RetryButton } from '../../../../components/RetryButton'
import { StudentPhoneMessage, StudentPhoneSection, phoneCard, phoneScreen, phoneTones } from '../../../../components/layout/student/StudentPhoneParts'
import { searchText } from '../../../../lib/text'
import type { StudentClassRoster } from '../services/studentClassService'
import { nameInitials } from './StudentClassMembers'

// Mỗi bạn một màu theo vị trí trong lớp, nên tìm kiếm không làm đổi màu.
const avatarTones = [phoneTones.blue, phoneTones.amber, phoneTones.green, phoneTones.pink, 'bg-[#ebe5fc] text-[#6241b5]', 'bg-[#d9f3f5] text-[#0f6470]']
const avatar = 'grid flex-none place-items-center rounded-full font-bold '

function StudentTeacherCard({ name }: { name: string }) {
  return (
    <div className="flex items-center gap-3.5 rounded-[18px] bg-[linear-gradient(120deg,#1b4f94,#2573d3)] p-4 text-white shadow-[0_10px_24px_#1b4f9433]">
      <span className={avatar + 'size-14 bg-white text-[18px] text-[#174f93] ring-3 ring-[#ffd166]'} aria-hidden="true">{nameInitials(name)}</span>
      <span className="min-w-0 flex-1">
        <strong className="block text-[18px] leading-[1.35] font-bold wrap-anywhere">{name}</strong>
        <span className="mt-0.5 flex items-center gap-1.5 text-[13.5px] text-[#dbe9fc]"><GraduationCap size={17} aria-hidden="true" />Giáo viên phụ trách</span>
      </span>
    </div>
  )
}

function StudentMemberRow({ name, tone, me }: { name: string; tone: string; me: boolean }) {
  return (
    <li data-me={me || undefined} className="group flex min-h-[62px] items-center gap-3 px-3.5 py-2.5 not-first:border-t not-first:border-[#e9eff7] data-me:bg-[#e3eefc]">
      <span className={avatar + 'size-[42px] text-[14px] ' + (me ? 'bg-[#1b4f94] text-white' : tone)} aria-hidden="true">{nameInitials(name)}</span>
      <strong className="min-w-0 flex-1 text-[15px] leading-[1.35] font-[650] wrap-anywhere group-data-me:font-bold">{name}</strong>
      {me && <span className="flex-none rounded-[9px] bg-[#1b4f94] px-2.5 py-[5px] text-[12px] leading-[1.25] font-bold text-white">Bạn</span>}
    </li>
  )
}

/** Tab Thành viên trên điện thoại: giáo viên trước, rồi tới em và cả lớp trong một danh sách cuộn cùng trang. */
export function StudentPhoneMembers({ roster, loadFailed, onRetry }: {
  roster: StudentClassRoster | null | undefined
  loadFailed: boolean
  onRetry: () => void
}) {
  const [query, setQuery] = useState('')
  if (!roster) return (
    <div className={phoneScreen}>
      {loadFailed ? <StudentPhoneMessage alert>Không tải được thành viên. <RetryButton onClick={onRetry} /></StudentPhoneMessage>
        : <StudentPhoneMessage>{roster === null ? 'Em chưa có lớp hiện tại.' : 'Đang tải thành viên…'}</StudentPhoneMessage>}
    </div>
  )
  const wanted = searchText(query)
  const students = roster.names.map((name, index) => ({ name, index })).filter(({ name }) => searchText(name).includes(wanted))
    .toSorted((first, second) => Number(second.index === roster.my_index) - Number(first.index === roster.my_index))
  return (
    <div className={phoneScreen}>
      {roster.teacher_name && <StudentPhoneSection title="Giáo viên">
        <StudentTeacherCard name={roster.teacher_name} />
      </StudentPhoneSection>}
      {roster.assistant_name && <StudentPhoneSection title="Trợ giảng">
        <ul className={phoneCard}><StudentMemberRow name={roster.assistant_name} tone={phoneTones.blue} me={false} /></ul>
      </StudentPhoneSection>}
      <StudentPhoneSection title="Học sinh" note={wanted ? `${students.length}/${roster.names.length} em` : `${roster.names.length} em`}>
        <label className="mb-[9px] flex min-h-12 items-center gap-2.5 rounded-[14px] border border-[#d8e3f0] bg-white px-3.5 focus-within:border-[#2573d3] focus-within:ring-2 focus-within:ring-[#2573d340]">
          <Search size={19} className="flex-none text-[#566d89]" aria-hidden="true" />
          <input type="search" aria-label="Tìm học sinh" placeholder="Tìm học sinh…" value={query} onChange={event => setQuery(event.target.value)}
            className="min-w-0 flex-1 bg-transparent text-[16px] [&&&]:outline-none! placeholder:text-[#566d89]" />
        </label>
        {students.length ? <ul className={phoneCard}>{students.map(({ name, index }) => <StudentMemberRow key={index} name={name} tone={avatarTones[index % avatarTones.length]} me={index === roster.my_index} />)}</ul>
          : <StudentPhoneMessage>{wanted ? 'Không tìm thấy học sinh phù hợp.' : 'Lớp chưa có học sinh.'}</StudentPhoneMessage>}
      </StudentPhoneSection>
    </div>
  )
}
