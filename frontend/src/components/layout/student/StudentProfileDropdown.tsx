'use client'

import { useId } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ChevronDown } from 'lucide-react'
import type { UserProfile } from './layoutTypes'
import { signOut } from '../../../features/auth/session/accessToken'

const profileAction = 'block rounded-[calc(.5*var(--student-unit))] px-[calc(.5*var(--student-unit))] py-[calc(.45*var(--student-unit))] text-[length:calc(.9*var(--student-unit))]'

export function StudentProfileDropdown({ user }: { user: UserProfile }) {
  const id = useId()
  const router = useRouter()
  const initials = user.name.trim().split(/\s+/).slice(-2).map(word => word.charAt(0)).join('').toLocaleUpperCase('vi')

  async function logout() {
    await signOut()
    router.push('/login')
  }

  return (
    <>
      <button className="inline-flex items-center gap-[calc(.45*var(--student-unit))] p-0 text-[color:var(--ink)] lg:gap-[calc(.8*var(--student-unit))]" type="button" aria-label={'Tài khoản ' + user.name} popoverTarget={id}>
        <span className="grid aspect-square size-[calc(3.05*var(--student-unit))] flex-none place-items-center rounded-[50%] bg-[linear-gradient(145deg,#e2eafb,#f2f5fc)]
          text-[length:calc(1.23*var(--student-unit))] font-extrabold tracking-[-.08em] text-[#153568] [&_img]:aspect-square [&_img]:w-full [&_img]:rounded-[inherit] [&_img]:object-cover
          [@media(max-width:480px)]:size-[calc(2.35*var(--student-unit))] [@media(max-width:480px)]:text-[length:calc(.98*var(--student-unit))]" aria-hidden="true">
          {user.avatarUrl ? <img src={user.avatarUrl} alt="" /> : initials}
        </span>
        <strong className="text-[length:calc(1.02*var(--student-unit))] font-extrabold tracking-[-.045em] whitespace-nowrap [@media(max-width:480px)]:hidden">{user.name}</strong>
        <ChevronDown className="h-[calc(1.25*var(--student-unit))] w-[calc(.88*var(--student-unit))] flex-none stroke-[1.8] [@media(max-width:480px)]:hidden" aria-hidden="true" />
      </button>
      <div id={id} className="fixed inset-auto top-[calc(4*var(--student-unit))] right-[max(var(--student-unit),var(--page-pad))] z-30 m-0 max-w-[min(calc(20*var(--student-unit)),90%)]
        rounded-[var(--student-unit)] border border-[var(--line)] bg-white p-[calc(1.05*var(--student-unit))] text-[color:var(--ink)] shadow-[var(--shadow)]" popover="auto">
        <h2 className="text-[length:var(--student-unit)]">{user.name}</h2>
        <p className="my-[calc(.55*var(--student-unit))] text-[length:calc(.9*var(--student-unit))] text-[color:var(--muted)]">Học sinh</p>
        <Link href="/change-password" className={profileAction + ' text-[#18365b] hover:bg-[#eef3fa]'}>Đổi mật khẩu</Link>
        <button type="button" className={profileAction + ' text-[#a3263f] hover:bg-[#fff0f3]'} onClick={logout}>Đăng xuất</button>
      </div>
    </>
  )
}
