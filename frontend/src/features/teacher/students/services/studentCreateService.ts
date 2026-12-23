import { authenticatedApi } from '../../../auth/session/authenticatedApi'

const url = '/teacher/students'

export type StudentCreateOptions = {
    class_required: boolean
    schools: string[]
    classes: { id: number; name: string; grade: number; count: number; capacity: number }[]
}

type CreateStudentRequest = {
    name: string
    phone: string
    school: string
    parent: string | null
    date_of_birth: string | null
    grade: number
    class_id: number | null
}

export async function getStudentCreateOptions(signal: AbortSignal) {
    const { data } = await authenticatedApi.get<StudentCreateOptions>(`${url}/create-options`, { signal })
    return data
}

export async function createStudent(request: CreateStudentRequest) {
    await authenticatedApi.post<{ id: number }>(url, request)
}
