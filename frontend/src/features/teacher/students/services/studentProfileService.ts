import { authenticatedApi } from '../../../auth/session/authenticatedApi'

export type StudentDetails = {
    full_name: string
    school_name: string | null
    date_of_birth: string | null
    parent_phone: string | null
    teacher_note: string | null
    profile_version: number
}

const profileUrl = (id: number) => `/teacher/students/${id}/profile`

export async function getStudentDetails(id: number, signal: AbortSignal) {
    const { data } = await authenticatedApi.get<StudentDetails>(profileUrl(id), { signal })
    return data
}

export async function saveStudentDetails(id: number, details: StudentDetails) {
    const { data } = await authenticatedApi.put<StudentDetails>(profileUrl(id), details)
    return data
}
