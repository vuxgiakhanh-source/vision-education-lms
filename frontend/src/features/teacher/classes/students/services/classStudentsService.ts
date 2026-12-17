import { authenticatedApi } from '../../../../auth/session/authenticatedApi'
import { directoryRows, type DirectoryEntry } from '../../../students/services/studentDirectoryService'

type Candidate = { student_id: number; version: number; full_name: string; phone_number: string }
type Roster = {
    name: string
    capacity: number
    grade: number
    can_add: boolean
    members: (DirectoryEntry & { date_of_birth: string | null })[]
    candidates: Candidate[]
}

const url = (classId: number) => `/teacher/classes/${classId}/students`

export async function getClassRoster(classId: number, signal: AbortSignal) {
    const { data } = await authenticatedApi.get<Roster>(url(classId), { signal })
    return data
}

export async function getClassStudents(classId: number, signal: AbortSignal) {
    const data = await getClassRoster(classId, signal)
    return {
        title: data.name, capacity: data.capacity, grade: data.grade, canAdd: data.can_add,
        students: directoryRows(data.members).map((row, index) => ({
            ...row.profile,
            birthDate: data.members[index].date_of_birth,
            absenceReason: row.absenceReason,
            scoreWarning: row.scoreWarning,
        })),
        available: data.candidates.map(student => ({
            key: String(student.student_id),
            label: `${student.full_name} · HS${student.student_id} · ${student.phone_number}`,
            student_id: student.student_id, version: student.version,
        })),
    }
}

export async function addClassStudents(classId: number, students: Pick<Candidate, 'student_id' | 'version'>[]) {
    await authenticatedApi.post(url(classId), { students })
}
