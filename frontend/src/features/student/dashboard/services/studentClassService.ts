import { authenticatedApi } from '../../../auth/session/authenticatedApi'

export type StudentClassRoster = {
    class_name: string
    teacher_name?: string | null
    assistant_name?: string | null
    names: string[]
    my_index: number | null
}

export async function getStudentClassMembers(signal: AbortSignal) {
    const { data } = await authenticatedApi.get<StudentClassRoster | null>('/student/class/members', { signal })
    return data
}
