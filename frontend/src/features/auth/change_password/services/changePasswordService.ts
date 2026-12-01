import { authenticatedApi } from '../../session/authenticatedApi'
import type { ChangePasswordFormData, ChangePasswordResponse } from '../types/changePasswordTypes'

export const changePasswordService = {
    async changePassword(data: ChangePasswordFormData): Promise<ChangePasswordResponse> {
        // Gửi kèm cookie phiên ghi nhớ để máy chủ giữ phiên của chính máy này, chỉ thu hồi phiên ở máy khác.
        const res = await authenticatedApi.put<ChangePasswordResponse>('/change-password', {
            new_password: data.newPassword,
            current_password: data.currentPassword || undefined,
        }, { withCredentials: true })
        return res.data
    }
}
