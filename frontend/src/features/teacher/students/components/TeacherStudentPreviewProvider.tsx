'use client'

import { createContext, useContext, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import type { Row as StudentRow } from '../studentRows'
import type { NewStudentPreview } from '../types/studentPreview'

const TeacherStudentPreviewContext = createContext<{
    added: StudentRow[]
    setAdded: Dispatch<SetStateAction<StudentRow[]>>
    newStudents: NewStudentPreview[]
    setNewStudents: Dispatch<SetStateAction<NewStudentPreview[]>>
} | null>(null)

export function TeacherStudentPreviewProvider({ children }: { children: ReactNode }) {
    // Contact details entered in the preview stay in memory only.
    const [added, setAdded] = useState<StudentRow[]>([])
    const [newStudents, setNewStudents] = useState<NewStudentPreview[]>([])

    return (
        <TeacherStudentPreviewContext.Provider value={{ added, setAdded, newStudents, setNewStudents }}>
            {children}
        </TeacherStudentPreviewContext.Provider>
    )
}

export function useTeacherStudentPreview() {
    const context = useContext(TeacherStudentPreviewContext)
    if (!context) throw new Error('TeacherStudentPreviewProvider is required.')
    return context
}
