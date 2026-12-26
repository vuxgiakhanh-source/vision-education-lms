'use client'

import { createContext, useContext, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft } from 'lucide-react'

/** Chỗ trống trong đầu trang điện thoại để mỗi màn đưa tên của mình lên. */
export const PhoneTitleSlot = createContext<HTMLElement | null>(null)

function focusHeading(heading: HTMLHeadingElement | null) {
  heading?.focus({ preventScroll: true })
}

export function StudentPhoneTitle({ title, note, back, focus }: {
  title: string
  note?: ReactNode
  back?: { label: string; onClick: () => void; disabled?: boolean }
  focus?: boolean
}) {
  const slot = useContext(PhoneTitleSlot)
  return slot && createPortal(
    <div className="flex items-center">
      {back && <button type="button" className="-ml-3 grid size-11 shrink-0 place-items-center rounded-full active:bg-white/15 disabled:opacity-50"
        onClick={back.onClick} disabled={back.disabled} aria-label={back.label}>
        <ArrowLeft size={22} aria-hidden="true" />
      </button>}
      <div className="@container min-w-0 flex-1">
        <h1 ref={focus ? focusHeading : undefined} tabIndex={focus ? -1 : undefined}
          className={`leading-[1.2] font-[750] tracking-[-.035em] outline-none ${focus || back ? 'text-[clamp(17px,11cqw,24px)] text-balance' : 'truncate text-[clamp(21px,6.1vw,25px)]'}`}>{title}</h1>
        {note && <p className="mt-0.5 truncate text-[13.5px] leading-[1.35] text-[#d3e1f5]">{note}</p>}
      </div>
    </div>,
    slot,
  )
}
