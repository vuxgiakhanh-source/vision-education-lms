'use client'

import { createContext, useContext, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

/** Chỗ trống trong đầu trang điện thoại để mỗi màn đưa tên của mình lên. */
export const PhoneTitleSlot = createContext<HTMLElement | null>(null)

export function StudentPhoneTitle({ title, note }: { title: string; note?: ReactNode }) {
  const slot = useContext(PhoneTitleSlot)
  return slot && createPortal(
    <>
      <h1 className="truncate text-[clamp(21px,6.1vw,25px)] leading-[1.2] font-[750] tracking-[-.035em]">{title}</h1>
      {note && <p className="mt-0.5 truncate text-[13.5px] leading-[1.35] text-[#d3e1f5]">{note}</p>}
    </>,
    slot,
  )
}
