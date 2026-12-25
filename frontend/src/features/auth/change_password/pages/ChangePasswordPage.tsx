import Image from 'next/image'
import bgImage from '../../../../assets/images/background.webp'
import { authFormStyles } from '../../AuthFormCard'
import { ChangePasswordForm } from '../components/ChangePasswordForm'

export function ChangePasswordPage() {
    return (
        <main className={`relative isolate flex min-h-screen w-full items-center justify-center overflow-hidden sm:p-6 lg:p-8 ${authFormStyles.phonePage}`}>
            <Image alt="" src={bgImage} fill sizes="100vw" quality={90} loading="eager"
                className={`pointer-events-none -z-10 object-cover sm:object-fill ${authFormStyles.phoneImage}`} />
            <div className="w-full max-w-[430px] flex items-center justify-center relative z-10">
                <ChangePasswordForm />
            </div>
        </main>
    )
}
