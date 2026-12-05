import Image from 'next/image'
import type { ReactNode } from 'react'
import logoImage from '../../assets/images/logo.webp'

export const authFormStyles = {
    title: 'mb-1 text-center text-[25px] font-bold tracking-tight text-[#132a4c]',
    description: 'mb-6 text-center text-sm text-[#49617d]',
    label: 'block text-[13px] font-semibold text-[#203b5b]',
    fieldIcon: 'pointer-events-none absolute left-3.5 text-[#456587]',
    passwordToggle: 'absolute right-1 grid size-10 cursor-pointer place-items-center rounded-lg text-[#456587] hover:bg-[#dceafa] hover:text-[#132a4c] focus-visible:outline-2 focus-visible:outline-[#18558e]',
    submit: 'mt-1 w-full cursor-pointer rounded-[14px] bg-[#19548d] py-3.5 text-sm font-semibold text-white shadow-[0_10px_24px_-8px_rgba(25,84,141,0.45)] transition-colors hover:bg-[#153f6c] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#18558e] disabled:cursor-wait',
    field: 'w-full py-3.5 rounded-[14px] border border-[#7389a3] bg-[#edf4fc] text-sm text-[#132a4c] placeholder-[#536b85] transition-colors focus:border-[#18558e] focus:bg-white focus:outline-2 focus:outline-offset-2 focus:outline-[#18558e]',
}

export function AuthFormCard({ children }: { children: ReactNode }) {
    return (
        <div className="flex w-full max-w-[430px] flex-col items-center rounded-[28px] border border-[#dbe6f4] bg-[#f6f9fe] p-6 shadow-[0_24px_64px_-20px_rgba(4,19,40,0.55)] sm:p-9">
            <Image
                src={logoImage}
                alt="Vision Education"
                width={72}
                height={48}
                className="mb-3 h-12 w-auto [filter:hue-rotate(-27deg)_saturate(.92)_brightness(.96)]"
            />
            {children}
        </div>
    )
}
