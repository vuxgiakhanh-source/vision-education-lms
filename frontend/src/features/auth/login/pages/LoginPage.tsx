import Image from 'next/image'
import bgImage from '../../../../assets/images/background.webp'
import { LoginForm } from "../components/LoginForm"
import styles from './LoginPage.module.css'

export function LoginPage() {
    return (
        <main className="relative isolate flex min-h-svh w-full items-center justify-center bg-[#102640] p-4 sm:p-6 lg:p-8">
            <Image
                alt=""
                src={bgImage}
                fill
                sizes="100vw"
                loading="eager"
                fetchPriority="low"
                className="pointer-events-none -z-10 object-cover object-[35%_center] lg:object-center"
            />
            <div className="flex w-full max-w-[1240px] sm:px-6">
                <div className={`${styles.formSlot} flex w-full justify-center lg:ms-auto lg:w-1/2`}>
                    <LoginForm />
                </div>
            </div>
        </main>
    )
}


