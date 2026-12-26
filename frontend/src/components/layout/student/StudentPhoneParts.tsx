import Link from 'next/link'
import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

// Các khối dùng chung của màn học sinh trên điện thoại.
export const phoneScreen = 'grid min-w-0 grid-cols-1 tracking-[-.01em] text-[#132a4c] [&_button:not(:disabled)]:cursor-pointer'
export const phoneCard = 'overflow-hidden rounded-[18px] border border-[#e0e8f3] bg-white'

const button = 'flex min-h-12 w-full items-center justify-center gap-2 rounded-[14px] px-4 text-[15px] font-[650] disabled:opacity-60 '
export const phonePrimary = button + 'bg-[#1f66bd] text-white active:bg-[#174f93]'
export const phoneSoft = button + 'bg-[#e3eefc] text-[#185aa9] active:bg-[#d3e4fa]'

export const phoneTones = {
  blue: 'bg-[#e3eefc] text-[#185aa9]',
  amber: 'bg-[#fff0d9] text-[#8a5005]',
  pink: 'bg-[#fde6f0] text-[#b02a68]',
  red: 'bg-[#fde8e6] text-[#b93527]',
  green: 'bg-[#dcf5e9] text-[#0c6b4b]',
  gray: 'bg-[#e9eef5] text-[#48617f]',
}
export type PhoneTone = keyof typeof phoneTones

const sectionLink = 'relative text-[13px] font-semibold text-[#1a5fb4] after:absolute after:-inset-x-2 after:-inset-y-3'

export function StudentPhoneSection({ title, note, action, children }: {
  title: string
  note?: string
  /** Truyền href để mở trang khác, onClick để chuyển trong cùng màn. */
  action?: { label: string; href?: string; onClick?: () => void }
  children: ReactNode
}) {
  return (
    <section className="mt-5 min-w-0 first:mt-0" aria-label={title}>
      <div className="mx-1 mb-[9px] flex items-baseline justify-between gap-3">
        <h2 className="min-w-0 text-[16.5px] leading-[1.3] font-bold tracking-[-.02em]">{title}</h2>
        {note && <span className="flex-none text-[13px] font-semibold text-[#1a5fb4]">{note}</span>}
        {action && (action.href
          ? <Link href={action.href} className={sectionLink + ' flex-none'}>{action.label}</Link>
          : <button type="button" onClick={action.onClick} className={sectionLink + ' flex-none'}>{action.label}</button>)}
      </div>
      {children}
    </section>
  )
}

export function StudentPhoneBadge({ tone, children }: { tone: PhoneTone; children: ReactNode }) {
  return <span className={'inline-block flex-none rounded-[9px] px-2.5 py-[5px] text-[12px] leading-[1.25] font-bold whitespace-nowrap ' + phoneTones[tone]}>{children}</span>
}

/** Một dòng trong thẻ: biểu tượng, tên, dòng phụ. Có href hoặc onClick thì cả dòng bấm được; action là nút riêng ở cuối dòng. */
export function StudentPhoneRow({ icon: Icon, tone, title, note, end, href, onClick, disabled, action, label }: {
  icon: LucideIcon
  tone: PhoneTone
  title: string
  note?: ReactNode
  end?: ReactNode
  href?: string
  onClick?: () => void
  disabled?: boolean
  label?: ReactNode
  action?: ReactNode
}) {
  const body = <>
    <span className={'grid size-10 flex-none place-items-center rounded-xl ' + phoneTones[tone]} aria-hidden="true"><Icon size={20} strokeWidth={1.9} /></span>
    <span className="min-w-0 flex-1">
      <strong className="line-clamp-2 text-[14.5px] leading-[1.35] font-[650] wrap-anywhere">{title}</strong>
      {note && <span className="mt-0.5 block text-[12.5px] leading-[1.4] text-[#566d89]">{note} {label}</span>}
    </span>
    {end}
  </>
  const line = 'flex min-h-[66px] min-w-0 flex-1 items-center gap-3 px-3.5 py-3 text-left -outline-offset-2! active:bg-[#f2f7fd]'
  return (
    <li className="flex items-center not-first:border-t not-first:border-[#e9eff7] has-[[data-student-new]]:bg-[#edf6ff] motion-safe:transition-colors motion-safe:duration-700">
      {href ? <Link href={href} className={line}>{body}</Link>
        : onClick ? <button type="button" className={line} onClick={onClick} disabled={disabled}>{body}</button>
        : <div className={line + ' active:bg-transparent'}>{body}</div>}
      {action}
    </li>
  )
}

/** Giờ hoặc ngày, vạch màu rồi tên buổi. Đặt trong phần tử có class `group`, thêm data-muted ở đó cho buổi phụ. */
export function StudentPhoneSession({ start, end, title, note, badge, trailing }: {
  start: string
  end?: string
  title: string
  note: string
  badge?: ReactNode
  trailing?: ReactNode
}) {
  return <>
    <span className="w-[46px] flex-none text-center tabular-nums">
      <b className="block text-[15.5px] leading-[1.35]">{start}</b>
      <span className="text-[12.5px] text-[#566d89]">{end}</span>
    </span>
    <span className="w-1 flex-none self-stretch rounded-full bg-[#2573d3] group-data-muted:bg-[#c3d0e0]" aria-hidden="true" />
    <span className="min-w-0 flex-1">
      {badge && <span className="mb-1.5 block">{badge}</span>}
      <strong className="block text-[16px] leading-[1.35] font-bold wrap-anywhere group-data-muted:font-semibold group-data-muted:text-[#3f5672]">{title}</strong>
      <span className="mt-0.5 block text-[12.5px] leading-[1.4] text-[#566d89]">{note}</span>
    </span>
    {trailing}
  </>
}

export function StudentPhoneMessage({ children, alert }: { children: ReactNode; alert?: boolean }) {
  return <div className={phoneCard + ' px-4 py-5 text-center text-[14px] leading-[1.5] text-[#566d89]'} role={alert ? 'alert' : 'status'}>{children}</div>
}

export function StudentPhoneChips<T extends string>({ label, value, options, onChange }: {
  label: string
  value: T
  options: readonly (readonly [T, string])[]
  onChange: (value: T) => void
}) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label={label}>
      {options.map(([id, name]) => (
        <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)}
          className="min-h-10 max-w-full rounded-full border border-[#d8e3f0] bg-white px-[clamp(11px,3.6vw,15px)] text-[13.5px] leading-[1.3] font-semibold text-[#48617f] aria-pressed:border-[#1b4f94] aria-pressed:bg-[#1b4f94] aria-pressed:text-white">
          {name}
        </button>
      ))}
    </div>
  )
}
