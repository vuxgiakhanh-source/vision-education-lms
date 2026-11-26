import type { UserRole } from '../../me/types/meTypes'

export type LoginFormData = {
    phoneNumber: string
    password: string
    remember?: boolean
}

export type LoginResponse = {
    access_token: string
    token_type: string
    must_change_password: boolean
    role?: UserRole
}
