export type ChangePasswordFormData = {
    newPassword: string
    currentPassword?: string
    confirmNewPassword: string
}

export type ChangePasswordResponse = {
    message: string
    access_token: string
}