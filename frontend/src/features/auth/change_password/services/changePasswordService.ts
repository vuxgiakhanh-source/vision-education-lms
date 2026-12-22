import { CanceledError } from 'axios'
import { getAccessToken, setAccessToken, tokenUserId } from '../../session/accessToken'
import { authenticatedApi } from '../../session/authenticatedApi'
import type { ChangePasswordFormData, ChangePasswordResponse } from '../types/changePasswordTypes'

export const changePasswordService = {
    async changePassword(data: ChangePasswordFormData): Promise<ChangePasswordResponse> {
        const original = getAccessToken()
        const res = await authenticatedApi.put<ChangePasswordResponse>('/change-password', {
            new_password: data.newPassword,
            current_password: data.currentPassword || undefined,
        }, { withCredentials: true })
        // Không khôi phục phiên đã đăng xuất hoặc ghi đè tài khoản vừa đổi ở thẻ khác.
        const current = getAccessToken()
        const fresh = res.data.access_token
        const userId = tokenUserId(original)
        if (!current || userId === null || tokenUserId(current) !== userId || tokenUserId(fresh) !== userId) {
            throw new CanceledError('Phiên đăng nhập đã thay đổi.')
        }
        if (current === original || res.config.headers.get('Authorization') === `Bearer ${current}`) setAccessToken(fresh)
        return res.data
    }
}
