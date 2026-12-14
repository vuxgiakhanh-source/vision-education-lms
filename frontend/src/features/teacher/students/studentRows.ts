import type { NewStudentPreview, StudentPreview } from './types/studentPreview'
import type { ClassPreview } from '../classes/types/classPreview'
import { classStudentPreview, studentsWithoutClass } from './mock/teacherClassStudents.mock'
export const unassigned = 'Chưa xếp lớp'
export const empty = { percent: null, score: '—', alert: false, note: '' }
export type Row = {
    profile?: StudentPreview
    id: string
    name: string
    group: string
    percent: number | null
    score: string
    alert: boolean
    note: string
}
export function studentRows(classes: ClassPreview[], newStudents: NewStudentPreview[], added: Row[]) {
    const rows: Row[] = newStudents.map((student, index) => ({
        ...empty,
        profile: student,
        name: student.name,
        id: 'HS-M' + (newStudents.length - index),
        group: classes.find((c) => c.id === student.classId)?.title ?? unassigned,
    }))
    rows.push(...added)
    for (const c of classes) {
        const id = (i: number) => c.id.toUpperCase() + '-' + String(i + 1).padStart(3, '0')
        const members = classStudentPreview[c.id] ?? []
        members.forEach((student, i) =>
            rows.push({
                ...student,
                profile: student,
                id: id(i),
                group: c.title,
                percent: student.present.includes('/') ? student.percent : null,
            }),
        )
        c.addedStudents?.forEach((name, i) => rows.push({ ...empty, name, group: c.title, id: id(members.length + i) }))
    }
    for (const [grade, names] of Object.entries(studentsWithoutClass)) {
        names.forEach((name, i) => {
            if (!classes.some((c) => c.addedStudents?.includes(name)))
                rows.push({ ...empty, name, group: unassigned, id: `HS${grade}-${i + 1}` })
        })
    }
    return rows
}
