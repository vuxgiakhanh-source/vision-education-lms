import { api } from '../../../../lib/axios'
import type { LoginFormData, LoginResponse } from '../types/loginTypes'

export const authService = {
    async login(data: LoginFormData): Promise<LoginResponse> {
        // withCredentials: nhận cookie phiên ghi nhớ (httpOnly) khi cô/em tick "Ghi nhớ đăng nhập".
        const res = await api.post<LoginResponse>('/login', {
            phone_number: data.phoneNumber,
            password: data.password,
            remember: Boolean(data.remember),
        }, { withCredentials: true })
        return res.data
    }
}  