'use client'

import Link from 'next/link'
import { useAuthProfile } from '../../auth/guards/AuthGuard'

export function StudentSettingsPage() {
    const profile = useAuthProfile()

    return (
        <section className="mx-auto w-full max-w-2xl p-4 sm:p-6" aria-labelledby="student-settings-title">
            <h1 id="student-settings-title" className="text-2xl font-bold text-[#18365b]">Cài đặt tài khoản</h1>
            <div className="mt-4 rounded-xl border border-[#dfe8f5] bg-white p-5 text-[#18365b]">
                <h2 className="font-semibold">Thông tin tài khoản</h2>
                <p className="mt-2 break-words">{profile?.full_name}</p>
                <Link className="mt-4 inline-flex rounded-md border border-[#b9cce5] px-4 py-2 font-semibold"
                    href="/change-password">
                    Đổi mật khẩu
                </Link>
            </div>
        </section>
    )
}
