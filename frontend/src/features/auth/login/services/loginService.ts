import { api } from '../../../../lib/axios'
import type { LoginFormData, LoginResponse } from '../types/loginTypes'

export const authService = {
    async login(data: LoginFormData): Promise<LoginResponse> {
        // withCredentials cho phép trình duyệt nhận cookie phiên ghi nhớ do API cấp.
        const res = await api.post<LoginResponse>('/login', {
            phone_number: data.phoneNumber,
            password: data.password,
            remember: true,
            ...(data.otp ? { otp: data.otp } : {}),
        }, { withCredentials: true, timeout: 30_000, headers: { Prefer: 'wait=24' } })
        return res.data
    }
}
