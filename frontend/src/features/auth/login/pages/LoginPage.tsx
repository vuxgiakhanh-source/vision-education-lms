import bgImage from '../../../../assets/images/background.webp'
import { LoginForm } from "../components/LoginForm"
import styles from './LoginPage.module.css'

export function LoginPage() {
    return (
        <main
            className="flex min-h-svh w-full items-center justify-center bg-[#102640] bg-cover bg-no-repeat bg-[position:35%_center] p-4 sm:p-6 lg:bg-center lg:p-8"
            style={{ backgroundImage: `url(${bgImage.src})` }}
        >
            <div className="flex w-full max-w-[1240px] sm:px-6">
                <div className={`${styles.formSlot} flex w-full justify-center lg:ms-auto lg:w-1/2`}>
                    <LoginForm />
                </div>
            </div>
        </main>
    )
}


