'use client'

import { RetryButton } from '../../../../components/RetryButton'
import { useEffect, useState, type ComponentProps } from 'react'
import { Eye, EyeOff, LockKeyhole } from 'lucide-react'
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
import { MIN_NEW_PASSWORD_CHARACTERS } from '../../passwordPolicy'
import type { ChangePasswordFormData } from '../types/changePasswordTypes'
import { AuthFormCard, authFormStyles } from '../../AuthFormCard'

function PasswordField({ id, label, toggleName, help, error, ...input }: ComponentProps<'input'> & {
    id: string; label: string; toggleName: string; help?: string; error?: string
}) {
    const [shown, setShown] = useState(false)
    const ToggleIcon = shown ? EyeOff : Eye
    return (
        <div className="space-y-1.5">
            <label htmlFor={id} className={authFormStyles.label}>{label}</label>
            <div className="relative flex items-center">
                <span className={authFormStyles.fieldIcon}><LockKeyhole className="size-4" strokeWidth={1.8} aria-hidden="true" /></span>
                <input id={id} type={shown ? 'text' : 'password'} {...input}
                    aria-invalid={Boolean(error)}
                    aria-describedby={[help && `${id}-help`, error && `${id}-error`].filter(Boolean).join(' ') || undefined}
                    className={`${authFormStyles.field} pl-10 pr-11`} />
                <button type="button" onClick={() => setShown(!shown)} aria-label={`${shown ? 'Ẩn' : 'Hiện'} ${toggleName}`}
                    className={authFormStyles.passwordToggle}>
                    <ToggleIcon className="size-4" strokeWidth={1.8} aria-hidden="true" />
                </button>
            </div>
            {help && <p id={`${id}-help`} className={`text-xs text-[#49617d] ${authFormStyles.phoneText}`}>{help}</p>}
            {error && <p id={`${id}-error`} role="alert" className={`mt-1 text-xs font-medium text-red-700 ${authFormStyles.phoneError}`}>{error}</p>}
        </div>
    )
}

export function ChangePasswordForm() {
    const [successMessage, setSuccessMessage] = useState<string | null>(null)
    const [account, setAccount] = useState<MeResponse | 'failed'>()
    const firstChange = account === 'failed' ? 'failed' : account?.must_change_password
    const role = account && account !== 'failed' ? account.role : undefined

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
                        <RetryButton onClick={() => window.location.reload()} />
                    </p>
                )}
                {firstChange === false && <PasswordField id="current-password" label="Mật khẩu hiện tại" toggleName="mật khẩu hiện tại"
                    placeholder="Nhập mật khẩu hiện tại" autoComplete="current-password" required
                    error={errors.currentPassword?.message} {...register('currentPassword')} />}
                <PasswordField id="new-password" label="Mật khẩu mới" toggleName="mật khẩu mới"
                    placeholder="Nhập mật khẩu mới" autoComplete="new-password" help={`Ít nhất ${MIN_NEW_PASSWORD_CHARACTERS} ký tự.`}
                    error={errors.newPassword?.message} {...register('newPassword')} />
                <PasswordField id="confirm-new-password" label="Xác nhận mật khẩu mới" toggleName="mật khẩu xác nhận"
                    placeholder="Nhập lại mật khẩu mới" autoComplete="new-password"
                    error={errors.confirmNewPassword?.message} {...register('confirmNewPassword')} />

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
                        router.replace(dashboardPath(role) ?? '/')
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-sm text-[13px] font-semibold text-[#0e5189] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#18558e] ${authFormStyles.phoneLink}`}
                >
                    <span>←</span>
                    <span>{firstChange === 'failed' ? 'Đăng xuất' : firstChange ? 'Quay lại đăng nhập' : 'Quay lại trang chủ'}</span>
                </button>
            </div>}
        </AuthFormCard>
    )
}
