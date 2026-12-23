'use client'

import { useEffect, useState } from 'react'
import { isAxiosError } from 'axios'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { signOut } from '../../session/accessToken'
import { dashboardPath } from '../../session/dashboardPath'
import type { MeResponse } from '../../me/types/meTypes'
import { useRouter } from 'next/navigation'
import { changePasswordSchema } from '../schemas/changePasswordSchema'
import { meService } from '../../me/services/meService'
import { changePasswordService } from '../services/changePasswordService'
import { MAX_PASSWORD_BYTES, MIN_NEW_PASSWORD_CHARACTERS } from '../../passwordPolicy'
import type { ChangePasswordFormData } from '../types/changePasswordTypes'
import { AuthFormCard, authFormStyles } from '../../AuthFormCard'

export function ChangePasswordForm() {
    const [showNewPassword, setShowNewPassword] = useState(false)
    const [showConfirmNewPassword, setShowConfirmNewPassword] = useState(false)
    const [successMessage, setSuccessMessage] = useState<string | null>(null)
    const [account, setAccount] = useState<MeResponse | 'failed'>()
    const firstChange = account === 'failed' ? 'failed' : account?.must_change_password
    const role = account && account !== 'failed' ? account.role : undefined
    const student = role === 'student'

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
            if (!controller.signal.aborted) setAccount(profile)
        }).catch(() => {
            if (!controller.signal.aborted) setAccount('failed')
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
        <AuthFormCard>
            {/* Header */}
            <h2 className={authFormStyles.title}>
                Đổi mật khẩu
            </h2>
            <p className={authFormStyles.description}>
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
                {firstChange === 'failed' && (
                    <p role="alert">
                        Chưa tải được tài khoản.{' '}
                        <button type="button" className="font-semibold underline" onClick={() => window.location.reload()}>
                            Thử lại
                        </button>
                    </p>
                )}
                {firstChange === false && <label className={authFormStyles.label}>
                    Mật khẩu hiện tại
                    <input type="password" autoComplete="current-password" required {...register('currentPassword')}
                        className={`${authFormStyles.field} mt-1 px-3.5`} />
                    {errors.currentPassword && <span role="alert">{errors.currentPassword.message}</span>}
                </label>}
                {/* Mật khẩu mới */}
                <div className="space-y-1.5">
                    <label htmlFor="new-password" className={authFormStyles.label}>
                        Mật khẩu mới
                    </label>
                    <div className="relative flex items-center">
                        <span className={authFormStyles.fieldIcon}>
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
                            className={`${authFormStyles.field} pl-10 pr-11`}
                        />
                        <button
                            type="button"
                            onClick={() => setShowNewPassword(!showNewPassword)}
                            aria-label={showNewPassword ? 'Ẩn mật khẩu mới' : 'Hiện mật khẩu mới'}
                            className={authFormStyles.passwordToggle}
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
                    <p id="new-password-help" className="text-xs text-[#49617d]">
                        Ít nhất {MIN_NEW_PASSWORD_CHARACTERS} ký tự, tối đa {MAX_PASSWORD_BYTES} byte UTF-8.
                    </p>
                    {errors.newPassword && (
                        <p id="new-password-error" className="text-red-700 text-xs mt-1 font-medium">{errors.newPassword.message}</p>
                    )}
                </div>

                {/* Xác nhận mật khẩu mới */}
                <div className="space-y-1.5">
                    <label htmlFor="confirm-new-password" className={authFormStyles.label}>
                        Xác nhận mật khẩu mới
                    </label>
                    <div className="relative flex items-center">
                        <span className={authFormStyles.fieldIcon}>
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
                            className={`${authFormStyles.field} pl-10 pr-11`}
                        />
                        <button
                            type="button"
                            onClick={() => setShowConfirmNewPassword(!showConfirmNewPassword)}
                            aria-label={showConfirmNewPassword ? 'Ẩn mật khẩu xác nhận' : 'Hiện mật khẩu xác nhận'}
                            className={authFormStyles.passwordToggle}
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
                        <p id="confirm-new-password-error" className="text-red-700 text-xs mt-1 font-medium">{errors.confirmNewPassword.message}</p>
                    )}
                </div>

                {/* Lỗi server */}
                {errors.root && (
                    <div role="alert" className="w-full p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-[14px] font-medium text-center">
                        {errors.root.message}
                    </div>
                )}

                {/* Nút Đổi mật khẩu */}
                <button
                    type="submit"
                    disabled={isSubmitting || Boolean(successMessage) || typeof firstChange !== 'boolean'}
                    className={authFormStyles.submit}
                >
                    {isSubmitting ? "Đang xử lí..." : "Đổi mật khẩu"}
                </button>
            </form>

            {firstChange !== undefined && !successMessage && <div className="mt-6 text-center">
                <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => {
                        if (firstChange) {
                            void signOut() // AuthGuard chuyển về đăng nhập khi phiên bị xóa.
                            return
                        }
                        router.replace(student ? '/student-settings' : dashboardPath(role) ?? '/')
                    }}
                    className="inline-flex items-center gap-1.5 rounded-sm text-[13px] font-semibold text-[#0e5189] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#18558e]"
                >
                    <span>←</span>
                    <span>{firstChange === 'failed' ? 'Đăng xuất' : firstChange ? 'Quay lại đăng nhập' : student ? 'Quay lại Cài đặt' : 'Quay lại trang chủ'}</span>
                </button>
            </div>}
        </AuthFormCard>
    )
}
