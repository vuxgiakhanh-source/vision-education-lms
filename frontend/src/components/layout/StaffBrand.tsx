import Image from 'next/image'
import Link from 'next/link'
import logo from '../../assets/images/logo.webp'

export const staffNavItem = 'flex h-10 items-center gap-3.5 rounded-[13px] px-3.5 text-left text-[13.5px] font-medium tracking-[-.035em]'

export function StaffBrand({ href, onNavigate, name }: { href: string; onNavigate?: () => void; name?: string }) {
    return (
        <Link
            data-teacher-brand
            href={href}
            onClick={onNavigate}
            className="flex h-[104px] shrink-0 items-center gap-3 px-1.5 pb-2 leading-[1.15]"
        >
            <Image
                src={logo}
                alt=""
                width={57}
                height={38}
                className="h-[38px] w-[57px] object-contain [filter:hue-rotate(-27deg)_saturate(.92)_brightness(.96)]"
                priority
            />
            <span className="text-[15px] tracking-[-.035em]">
                {name && name !== 'Vision Education' ? (
                    name
                ) : (
                    <>
                        <strong className="block font-extrabold text-[#092547]">Vision</strong>Education
                    </>
                )}
            </span>
        </Link>
    )
}
