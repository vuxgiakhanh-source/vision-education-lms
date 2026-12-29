'use client'

import { useEffect, useState, useSyncExternalStore } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { isAxiosError } from 'axios'
import { useRouter } from 'next/navigation'
import { loginSchema } from '../schemas/loginSchema'
import { authService } from '../services/loginService'
import type { LoginFormData } from '../types/loginTypes'
import { setAccessToken } from '../../session/accessToken'
import { dashboardPath } from '../../session/dashboardPath'
import { AuthFormCard, authFormStyles } from '../../AuthFormCard'

const subscribeToHydration = () => () => {}
const clientReady = () => true
const serverReady = () => false

function LoginProgress() {
    const [slow, setSlow] = useState(false)
    useEffect(() => {
        const timer = window.setTimeout(() => setSlow(true), 3000)
        return () => window.clearTimeout(timer)
    }, [])
    return slow ? (
        <p role="status" className={`text-center text-sm text-slate-700 ${authFormStyles.phoneText}`}>
            Đang chờ phản hồi. Bạn cứ giữ trang này mở, không cần bấm đăng nhập lại.
        </p>
    ) : null
}

export function LoginForm() {
    const [showPassword, setShowPassword] = useState(false)
    const [showHelp, setShowHelp] = useState(false)
    const [needsCode, setNeedsCode] = useState(false)
    const ready = useSyncExternalStore(subscribeToHydration, clientReady, serverReady)

    const router = useRouter()

    const { register, handleSubmit, formState: { errors, isSubmitting }, setError, resetField } = useForm<LoginFormData>({
        resolver: zodResolver(loginSchema)
    })

    async function onSubmit(data: LoginFormData) {
        try {
            const res = await authService.login(data)
            setAccessToken(res.access_token)
            if (res.must_change_password) {
                router.replace('/change-password')
            }
            else {
                router.replace(dashboardPath(res.role) ?? '/')
            }
        } catch (error) {
            let message = 'Đăng nhập thất bại. Vui lòng thử lại.'

            if (isAxiosError<{ detail?: unknown }>(error)) {
                const detail = error.response?.data?.detail
                if (typeof detail === 'string' && detail.trim()) {
                    message = detail
                } else if (detail && typeof detail === 'object' && 'code' in detail) {
                    // Chỉ admin đã bật xác thực hai lớp mới gặp bước này.
                    resetField('otp')
                    setNeedsCode(true)
                    if (detail.code === 'OTP_REQUIRED') return
                    message = 'Mã xác thực không đúng hoặc đã hết hạn.'
                }
            }

            setError('root', { message })
        }
    }

    return (
        <AuthFormCard>
            {/* Header */}
            <h2 className={authFormStyles.title}>
                Chào mừng trở lại!
            </h2>
            <p className={authFormStyles.description}>
                Đăng nhập để tiếp tục hành trình học tập
            </p>

            {/* Form */}
            <form method="post" noValidate className="w-full space-y-4" onSubmit={handleSubmit(onSubmit)}>
                {/* Input Số điện thoại */}
                <div className="space-y-1.5">
                    <label htmlFor="login-phone" className={authFormStyles.label}>
                        Số điện thoại
                    </label>
                    <div className="relative flex items-center">
                        <span className={authFormStyles.fieldIcon}>
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" />
                            </svg>
                        </span>
                        <input
                            id="login-phone"
                            type="tel"
                            autoComplete="username"
                            placeholder="Nhập số điện thoại"
                            {...register("phoneNumber")}
                            className={`${authFormStyles.field} pl-10 pr-4`}
                        />
                    </div>
                    {errors.phoneNumber && (
                        <p className={`text-red-500 text-xs mt-1 font-medium ${authFormStyles.phoneError}`}>{errors.phoneNumber.message}</p>
                    )}
                </div>

                {/* Input Mật khẩu */}
                <div className="space-y-1.5">
                    <label htmlFor="login-password" className={authFormStyles.label}>
                        Mật khẩu
                    </label>
                    <div className="relative flex items-center">
                        <span className={authFormStyles.fieldIcon}>
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                            </svg>
                        </span>
                        <input
                            id="login-password"
                            type={showPassword ? "text" : "password"}
                            autoComplete="current-password"
                            placeholder="Nhập mật khẩu"
                            {...register("password")}
                            className={`${authFormStyles.field} pl-10 pr-11`}
                        />
                        {/* Nút mắt */}
                        <button
                            type="button"
                            onClick={() => setShowPassword(!showPassword)}
                            aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                            className={authFormStyles.passwordToggle}
                        >
                            {showPassword ? (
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
                    {errors.password && (
                        <p className={`text-red-500 text-xs mt-1 font-medium ${authFormStyles.phoneError}`}>{errors.password.message}</p>
                    )}
                    <div className="flex justify-end pt-0.5">
                        <button type="button" className={`-my-1 min-h-6 cursor-pointer text-xs font-semibold text-[#0e5189] hover:underline ${authFormStyles.phoneLink}`}
                            aria-controls="login-help" aria-expanded={showHelp} onClick={() => setShowHelp(open => !open)}>
                            Quên mật khẩu?
                        </button>
                    </div>
                    <p id="login-help" hidden={!showHelp} className={`text-sm leading-relaxed text-[#203b5b] ${authFormStyles.phoneText}`}>
                        Hãy liên hệ giáo viên hoặc quản trị viên để được cấp lại mật khẩu.
                        Đăng nhập bằng mật khẩu tạm rồi đặt mật khẩu mới.
                    </p>
                </div>

                {needsCode && (
                    <div className="space-y-1.5">
                        <label htmlFor="login-otp" className={authFormStyles.label}>
                            Mã xác thực
                        </label>
                        <input
                            id="login-otp"
                            autoComplete="one-time-code"
                            autoFocus
                            placeholder="6 số trong ứng dụng, hoặc mã khôi phục"
                            {...register('otp')}
                            className={`${authFormStyles.field} px-4`}
                        />
                        {errors.otp && (
                            <p className={`text-red-500 text-xs mt-1 font-medium ${authFormStyles.phoneError}`}>{errors.otp.message}</p>
                        )}
                    </div>
                )}

                {/* Hiển thị lỗi từ server */}
                {errors.root && (
                    <div className="w-full p-3 bg-red-50 border border-red-200 text-red-600 text-xs rounded-[14px] font-medium text-center">
                        {errors.root.message}
                    </div>
                )}

                {/* Nút Đăng nhập Gradient xanh tím */}
                <button
                    type="submit"
                    disabled={!ready || isSubmitting}
                    className={authFormStyles.submit}
                >
                    {isSubmitting ? "Đang đăng nhập..." : "Đăng nhập"}
                </button>
                {isSubmitting && <LoginProgress />}
            </form>

            <div className="mt-5 flex w-full items-start gap-3 rounded-[16px] border border-[#d2e1f3] bg-[#e8f1fc] p-3.5 max-sm:mt-8 max-sm:border-0 max-sm:bg-transparent max-sm:p-0">
                <div className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-[#d4e5f8] text-[#18558e] max-sm:hidden">
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                    </svg>
                </div>
                <p className={`text-left text-xs leading-relaxed text-[#3f5b78] max-sm:text-center ${authFormStyles.phoneText}`}>
                    <strong className="font-semibold text-[#203b5b] max-sm:text-inherit">Tài khoản do quản trị viên cung cấp.</strong> Vui lòng liên hệ giáo viên hoặc quản trị viên nếu bạn cần hỗ trợ.
                </p>
            </div>
        </AuthFormCard>
    )
}
