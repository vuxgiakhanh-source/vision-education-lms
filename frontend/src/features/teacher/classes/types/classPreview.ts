import type { ClassGrade } from '../create/types/classSetup'
import type { ClassSessionPreview } from '../sessions/types/classSessionPreview'

export type ClassPreview = {
    id: string
    title: string
    grade: ClassGrade
    capacity?: number
    topic?: string
    students: number
    addedStudents?: string[]
    lessons: number
    schedule?: ClassSessionPreview[]
    live?: boolean
}
