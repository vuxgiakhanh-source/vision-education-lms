import { authenticatedApi } from '../../../auth/session/authenticatedApi'

export type StudentAccount = {
    can_manage: boolean
    full_name: string
    phone_number: string
    is_active: boolean
    must_change_password: boolean
}

const accountUrl = (studentId: number) => `/teacher/students/${studentId}/account`

export async function getStudentAccount(studentId: number, signal: AbortSignal) {
    const { data } = await authenticatedApi.get<StudentAccount>(accountUrl(studentId), { signal })
    return data
}

export async function updateLoginPhone(studentId: number, phone: string, expectedPhone: string) {
    const { data } = await authenticatedApi.put<StudentAccount>(`${accountUrl(studentId)}/phone`, {
        phone_number: phone, expected_phone: expectedPhone,
    })
    return data
}

export async function resetStudentPassword(studentId: number) {
    const { data } = await authenticatedApi.post<StudentAccount>(`${accountUrl(studentId)}/reset-password`)
    return data
}

export async function setStudentAccountActive(studentId: number, active: boolean) {
    const { data } = await authenticatedApi.put<StudentAccount>(`${accountUrl(studentId)}/active`, { is_active: active })
    return data
}
