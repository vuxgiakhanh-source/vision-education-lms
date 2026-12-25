import Image from 'next/image'
import type { ReactNode } from 'react'
import logoImage from '../../assets/images/logo.webp'

// Điện thoại (max-sm): bỏ khung thẻ, chữ sáng nằm thẳng trên nền xanh đậm. Từ máy tính bảng trở lên giữ thẻ sáng.
export const authFormStyles = {
    phonePage: 'max-sm:min-h-svh max-sm:bg-[linear-gradient(#1b3d6d,#0f2240_70%)]',
    phoneImage: 'max-sm:h-[420px]! max-sm:object-[0%_center] max-sm:opacity-[.28] max-sm:[mask-image:linear-gradient(#000,transparent)]',
    phoneText: 'max-sm:text-[#c6d7ee]',
    phoneLink: 'max-sm:text-[#a9ccf7] max-sm:focus-visible:outline-[#a9ccf7]',
    phoneError: 'max-sm:text-[#ffc2c2]',
    title: 'mb-1 text-center text-[25px] font-bold tracking-tight text-[#132a4c] max-sm:text-[28px] max-sm:text-white',
    description: 'mb-6 text-center text-sm text-[#49617d] max-sm:mb-8 max-sm:text-[#c6d7ee]',
    label: 'block text-[13px] font-semibold text-[#203b5b] max-sm:text-[#e3edfa]',
    fieldIcon: 'pointer-events-none absolute left-3.5 text-[#456587]',
    passwordToggle: 'absolute right-1 grid size-10 cursor-pointer place-items-center rounded-lg text-[#456587] hover:bg-[#dceafa] hover:text-[#132a4c] focus-visible:outline-2 focus-visible:outline-[#18558e]',
    submit: 'mt-1 w-full cursor-pointer rounded-[14px] bg-[#19548d] py-3.5 text-sm font-semibold text-white shadow-[0_10px_24px_-8px_rgba(25,84,141,0.45)] transition-colors hover:bg-[#153f6c] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#18558e] disabled:cursor-wait max-sm:min-h-14 max-sm:bg-[#2573d3] max-sm:text-base max-sm:hover:bg-[#1f66bd] max-sm:focus-visible:outline-[#a9ccf7]',
    field: 'w-full py-3.5 rounded-[14px] border border-[#7389a3] bg-[#edf4fc] text-sm text-[#132a4c] placeholder-[#536b85] transition-colors focus:border-[#18558e] focus:bg-white focus:outline-2 focus:outline-offset-2 focus:outline-[#18558e] max-sm:min-h-14 max-sm:border-transparent max-sm:bg-white max-sm:text-base max-sm:focus:outline-[#8fc0ff]',
}

export function AuthFormCard({ children }: { children: ReactNode }) {
    return (
        <div className="flex w-full max-w-[430px] flex-col items-center rounded-[28px] border border-[#dbe6f4] bg-[#f6f9fe] p-6 shadow-[0_24px_64px_-20px_rgba(4,19,40,0.55)] max-sm:border-0 max-sm:bg-transparent max-sm:text-[#e3edfa] max-sm:shadow-none sm:p-9">
            <Image
                src={logoImage}
                alt="Vision Education"
                width={72}
                height={48}
                className="mb-3 h-12 w-auto [filter:hue-rotate(-27deg)_saturate(.92)_brightness(.96)] max-sm:mb-5 max-sm:h-[62px] max-sm:[filter:brightness(0)_invert(1)]"
            />
            {children}
        </div>
    )
}
