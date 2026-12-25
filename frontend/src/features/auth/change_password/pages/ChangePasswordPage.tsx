import Image from 'next/image'
import bgImage from '../../../../assets/images/background.webp'
import { ChangePasswordForm } from '../components/ChangePasswordForm'

export function ChangePasswordPage() {
    return (
        <main className="relative isolate flex min-h-screen w-full items-center justify-center overflow-hidden p-4 sm:p-6 lg:p-8">
            <Image alt="" src={bgImage} fill sizes="100vw" quality={90} loading="eager" className="pointer-events-none -z-10 object-fill" />
            <div className="w-full max-w-[430px] flex items-center justify-center relative z-10">
                <ChangePasswordForm />
            </div>
        </main>
    )
}
