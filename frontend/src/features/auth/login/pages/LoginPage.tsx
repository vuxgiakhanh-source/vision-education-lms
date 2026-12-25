import Image from 'next/image'
import bgImage from '../../../../assets/images/background.webp'
import { authFormStyles } from '../../AuthFormCard'
import { LoginForm } from "../components/LoginForm"

const formSlot = [
    'flex w-full justify-center lg:ms-auto lg:w-1/2 [translate:clamp(0px,20vw_-_230px,60px)]',
    '[@media(min-width:1600px)_and_(min-height:800px)]:[translate:112px]',
    '[@media(min-width:1600px)_and_(min-height:800px)]:[&>div]:[--spacing:0.29rem]',
    '[@media(min-width:1600px)_and_(min-height:800px)]:[&>div]:[--text-xs:0.87rem]',
    '[@media(min-width:1600px)_and_(min-height:800px)]:[&>div]:[--text-sm:1.015rem]',
    '[@media(min-width:1600px)_and_(min-height:800px)]:[&>div]:[max-inline-size:500px]',
    '[@media(min-width:1600px)_and_(min-height:800px)]:[&_h2]:text-[1.8125rem]',
    '[@media(min-width:1600px)_and_(min-height:800px)]:[&_label]:text-[0.9375rem]',
].join(' ')

export function LoginPage() {
    return (
        <main className={`relative isolate flex min-h-svh w-full items-center justify-center bg-[#102640] sm:p-6 lg:p-8 ${authFormStyles.phonePage}`}>
            <Image
                alt=""
                src={bgImage}
                fill
                sizes="100vw"
                quality={90}
                loading="eager"
                fetchPriority="low"
                className={`pointer-events-none -z-10 object-cover object-[35%_center] lg:object-center ${authFormStyles.phoneImage}`}
            />
            <div className="flex w-full max-w-[1240px] sm:px-6">
                <div className={formSlot}>
                    <LoginForm />
                </div>
            </div>
        </main>
    )
}


