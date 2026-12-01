'use client'

import { useEffect, useState } from 'react'
import { isAxiosError } from 'axios'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { changePasswordSchema } from '../schemas/changePasswordSchema'
import { meService } from '../../me/services/meService'
import { changePasswordService } from '../services/changePasswordService'
import { MAX_PASSWORD_BYTES, MIN_NEW_PASSWORD_CHARACTERS } from '../../passwordPolicy'
import type { ChangePasswordFormData } from '../types/changePasswordTypes'
import logoImage from '../../../../assets/images/logo.webp'

export function ChangePasswordForm() {
    const [showNewPassword, setShowNewPassword] = useState(false)
    const [showConfirmNewPassword, setShowConfirmNewPassword] = useState(false)
    const [successMessage, setSuccessMessage] = useState<string | null>(null)
    const [firstChange, setFirstChange] = useState<boolean | 'failed'>()

    const router = useRouter()

    const {
        register,
        handleSubmit,
        formState: { errors, isSubmitting },
        setError
    } = useForm<ChangePasswordFormData>({
        resolver: zodResolver(changePasswordSchema)
    })

    useEffect(() => {
        const controller = new AbortController()
        void meService.getMe(controller.signal).then(profile => {
            if (!controller.signal.aborted) setFirstChange(profile.must_change_password)
        }).catch(() => {
            if (!controller.signal.aborted) setFirstChange('failed')
        })
        return () => controller.abort()
    }, [])

    useEffect(() => {
        if (!successMessage) return
        const timer = window.setTimeout(() => router.replace('/'), 1_500)
        return () => window.clearTimeout(timer)
    }, [router, successMessage])

    async function onSubmit(data: ChangePasswordFormData) {
        if (successMessage || typeof firstChange !== 'boolean') return
        if (!firstChange && !data.currentPassword) {
            setError('currentPassword', { message: 'Nhập mật khẩu hiện tại.' })
            return
        }
        try {
            const res = await changePasswordService.changePassword(data)
            setSuccessMessage(res.message)
        } catch (error) {
            const detail = isAxiosError<{ detail?: unknown }>(error) ? error.response?.data?.detail : undefined
            const message = typeof detail === 'string' && detail.trim()
                ? detail
                : 'Đổi mật khẩu thất bại. Vui lòng thử lại.'
            setError("root", {
                message
            })
        }
    }

    return (
        <div className="w-full max-w-[430px] bg-white rounded-[32px] p-8 sm:p-9 shadow-[0_20px_60px_-15px_rgba(0,0,0,0.1)] flex flex-col items-center border border-white">
            {/* Logo VE */}
            <div className="mb-4">
                <img
                    src={logoImage.src}
                    alt="Vision Education Logo"
                    className="h-12 w-auto object-contain drop-shadow-sm"
                />
            </div>

            {/* Header */}
            <h2 className="text-[23px] font-bold text-[#1e2329] mb-1.5 text-center tracking-tight">
                Đổi mật khẩu
            </h2>
            <p className="text-[13px] text-[#8b95a5] mb-6 text-center font-normal">
                Vui lòng nhập mật khẩu mới của bạn
            </p>

            {/* Thông báo thành công */}
            {successMessage && (
                <div className="w-full p-3 bg-green-50 border border-green-200 text-green-700 text-xs rounded-[14px] font-medium text-center mb-4">
                    {successMessage} - Đang chuyển hướng...
                </div>
            )}

            {/* Form */}
            <form className="w-full space-y-4" onSubmit={handleSubmit(onSubmit)}>
                {firstChange === 'failed' && <p role="alert">Chưa tải được tài khoản. Hãy làm mới trang rồi thử lại.</p>}
                {firstChange === false && <label className="block text-sm font-medium text-slate-700">
                    Mật khẩu hiện tại
                    <input type="password" autoComplete="current-password" required {...register('currentPassword')}
                        className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-3" />
                    {errors.currentPassword && <span role="alert">{errors.currentPassword.message}</span>}
                </label>}
                {/* Mật khẩu mới */}
                <div className="space-y-1.5">
                    <label htmlFor="new-password" className="block text-[12px] font-semibold text-[#374151]">
                        Mật khẩu mới
                    </label>
                    <div className="relative flex items-center">
                        <span className="absolute left-3.5 text-[#9ca3af] pointer-events-none">
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                            </svg>
                        </span>
                        <input
                            id="new-password"
                            type={showNewPassword ? "text" : "password"}
                            autoComplete="new-password"
                            aria-describedby={errors.newPassword ? 'new-password-help new-password-error' : 'new-password-help'}
                            aria-invalid={Boolean(errors.newPassword)}
                            placeholder="Nhập mật khẩu mới"
                            {...register("newPassword")}
                            className="w-full pl-10 pr-11 py-3.5 text-[13px] bg-[#f8f9fd] border border-[#edf0f7] rounded-[14px] focus:outline-none focus:ring-2 focus:ring-[#6366f1]/40 focus:bg-white transition-all text-[#1f2937] placeholder-[#a0aec0]"
                        />
                        <button
                            type="button"
                            onClick={() => setShowNewPassword(!showNewPassword)}
                            className="absolute right-3.5 text-[#9ca3af] hover:text-[#6b7280] cursor-pointer focus:outline-none p-1"
                        >
                            {showNewPassword ? (
                                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858-5.908a10.025 10.025 0 011.53-.163c4.478 0 8.268 2.943 9.542 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21m-2.122-2.122L3 3" />
                                </svg>
                            ) : (
                                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                                </svg>
                            )}
                        </button>
                    </div>
                    <p id="new-password-help" className="text-xs text-slate-600">
                        Ít nhất {MIN_NEW_PASSWORD_CHARACTERS} ký tự, tối đa {MAX_PASSWORD_BYTES} byte UTF-8.
                    </p>
                    {errors.newPassword && (
                        <p id="new-password-error" className="text-red-500 text-xs mt-1 font-medium">{errors.newPassword.message}</p>
                    )}
                </div>

                {/* Xác nhận mật khẩu mới */}
                <div className="space-y-1.5">
                    <label htmlFor="confirm-new-password" className="block text-[12px] font-semibold text-[#374151]">
                        Xác nhận mật khẩu mới
                    </label>
                    <div className="relative flex items-center">
                        <span className="absolute left-3.5 text-[#9ca3af] pointer-events-none">
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                            </svg>
                        </span>
                        <input
                            id="confirm-new-password"
                            type={showConfirmNewPassword ? "text" : "password"}
                            autoComplete="new-password"
                            aria-invalid={Boolean(errors.confirmNewPassword)}
                            aria-describedby={errors.confirmNewPassword ? 'confirm-new-password-error' : undefined}
                            placeholder="Nhập lại mật khẩu mới"
                            {...register("confirmNewPassword")}
                            className="w-full pl-10 pr-11 py-3.5 text-[13px] bg-[#f8f9fd] border border-[#edf0f7] rounded-[14px] focus:outline-none focus:ring-2 focus:ring-[#6366f1]/40 focus:bg-white transition-all text-[#1f2937] placeholder-[#a0aec0]"
                        />
                        <button
                            type="button"
                            onClick={() => setShowConfirmNewPassword(!showConfirmNewPassword)}
                            className="absolute right-3.5 text-[#9ca3af] hover:text-[#6b7280] cursor-pointer focus:outline-none p-1"
                        >
                            {showConfirmNewPassword ? (
                                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858-5.908a10.025 10.025 0 011.53-.163c4.478 0 8.268 2.943 9.542 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21m-2.122-2.122L3 3" />
                                </svg>
                            ) : (
                                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                                </svg>
                            )}
                        </button>
                    </div>
                    {errors.confirmNewPassword && (
                        <p id="confirm-new-password-error" className="text-red-500 text-xs mt-1 font-medium">{errors.confirmNewPassword.message}</p>
                    )}
                </div>

                {/* Lỗi server */}
                {errors.root && (
                    <div role="alert" className="w-full p-3 bg-red-50 border border-red-200 text-red-600 text-xs rounded-[14px] font-medium text-center">
                        {errors.root.message}
                    </div>
                )}

                {/* Nút Đổi mật khẩu */}
                <button
                    type="submit"
                    disabled={isSubmitting || Boolean(successMessage) || typeof firstChange !== 'boolean'}
                    className="w-full py-3.5 bg-gradient-to-r from-[#5a60ec] to-[#7076f7] hover:from-[#4f55e0] hover:to-[#6369eb] active:scale-[0.99] text-white font-medium text-sm rounded-[14px] transition-all shadow-[0_10px_25px_rgba(90,96,236,0.35)] cursor-pointer mt-2"
                >
                    {isSubmitting ? "Đang xử lí..." : "Đổi mật khẩu"}
                </button>
            </form>

            {/* Quay lại đăng nhập */}
            <div className="mt-6 text-center">
                <Link
                    href="/login"
                    className="inline-flex items-center gap-1.5 text-[13px] text-[#4b5563] hover:text-[#111827] font-medium transition-colors"
                >
                    <span>←</span>
                    <span>Quay lại đăng nhập</span>
                </Link>
            </div>
        </div>
    )
}
