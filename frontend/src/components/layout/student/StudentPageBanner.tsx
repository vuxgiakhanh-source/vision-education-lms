import type { ReactNode } from 'react'
import { StudentPhoneTitle } from './StudentPhoneTitle'

const banner = [
  'relative isolate flex max-sm:hidden items-center overflow-hidden text-white shadow-[inset_0_0_0_1px_#a4c7ff23]',
  'bg-[linear-gradient(110deg,#12294b_1%,#18365f_52%,#1b3b65)]',
  'before:pointer-events-none before:absolute before:inset-y-0 before:right-0 before:-z-10',
  'before:bg-[url(./features/student/dashboard/assets/class-banner.webp)] before:bg-cover before:bg-no-repeat before:bg-position-[right_49%]',
  'before:[mask-image:linear-gradient(90deg,transparent_4%,#000_53%)]',
  'before:w-[min(61%,56*var(--student-unit))] [@container(max-width:45em)]:before:w-[70%]',
].join(' ')

const fullSize = [
  'min-h-[calc(9.3*var(--student-unit))] gap-[calc(1.82*var(--student-unit))] rounded-[calc(1.45*var(--student-unit))]',
  'py-[calc(1.4*var(--student-unit))] px-[clamp(1.3*var(--student-unit),2.15vw,2.2*var(--student-unit))]',
  '[@container(max-width:45em)]:min-h-[calc(7.4*var(--student-unit))] [@container(max-width:45em)]:gap-[var(--student-unit)]',
].join(' ')

const fullIcon = [
  'w-[calc(5.66*var(--student-unit))] rounded-[calc(1.25*var(--student-unit))] bg-[linear-gradient(155deg,#396ba9,#264f84)]',
  'shadow-[inset_0_0_0_1px_#719bce30,0_8px_14px_#0b22458c] [&_svg]:size-[calc(3.05*var(--student-unit))]',
  '[@container(max-width:45em)]:w-[calc(4.25*var(--student-unit))] [@container(max-width:45em)]:rounded-[calc(.95*var(--student-unit))]',
  '[@container(max-width:45em)]:[&_svg]:size-[calc(2.25*var(--student-unit))]',
].join(' ')

const fullTitle = [
  'tracking-[-.07em] text-[clamp(2*var(--student-unit),1.4*var(--student-unit)_+_1.2vw,2.65*var(--student-unit))]',
  '[@container(max-width:45em)]:text-[clamp(1.7*var(--student-unit),1.27*var(--student-unit)_+_2.8vw,2.1*var(--student-unit))]',
].join(' ')

const copy = [
  'min-w-0 [&>h1+*]:mt-[calc(.67*var(--student-unit))] [&>h1+*]:text-[#edf4ff] [&>h1+*]:tracking-[-.025em]',
  // Preserve the banner's font size over the dashboard's unlayered .heroMeta rule.
  '[&>h1+*]:text-[clamp(.83*var(--student-unit),.6*var(--student-unit)_+_.4vw,1.14*var(--student-unit))]!',
].join(' ')

export function StudentPageBanner({ title, phoneNote, icon, children, className, compact }: {
  title: string
  /** Dòng phụ trên điện thoại, thay cho children. */
  phoneNote?: string
  icon: ReactNode
  children?: ReactNode
  className?: string
  compact?: boolean
}) {
  return (
    <>
    <StudentPhoneTitle title={title} note={phoneNote} />
    <header className={[
      banner,
      compact ? 'min-h-[3.35rem] gap-[.85rem] rounded-[1rem] px-[clamp(.9rem,2cqi,1.8rem)] py-2' : fullSize,
      className,
    ].filter(Boolean).join(' ')}>
      <div aria-hidden="true" className={[
        'grid aspect-square flex-none place-items-center [&_svg]:fill-none [&_svg]:stroke-current [&_svg]:stroke-[2.05]',
        compact ? 'w-7 [&_svg]:size-[1.55rem]' : fullIcon,
      ].join(' ')}>
        {icon}
      </div>
      <div className={copy}>
        <h1 className={[
          'font-extrabold leading-[1.1]',
          compact ? 'text-[clamp(1.22rem,1.05rem_+_.65cqi,1.52rem)] tracking-[-.05em]' : fullTitle,
        ].join(' ')}>{title}</h1>
        {children}
      </div>
    </header>
    </>
  )
}
