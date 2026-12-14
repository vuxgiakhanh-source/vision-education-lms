'use client'

import { createContext, useContext, useState, type ReactNode } from 'react'
import { createGradeFilePreview } from '../mock/teacherClassFiles.mock'
import type { GradeFilePreview } from '../types/gradeFilePreview'

const TeacherMaterialPreviewContext = createContext<{
    gradeFiles: Partial<Record<number, GradeFilePreview[]>>
    updateGradeFiles: (grade: number, update: (files: GradeFilePreview[]) => GradeFilePreview[]) => void
} | null>(null)

export function TeacherMaterialPreviewProvider({ children }: { children: ReactNode }) {
    const [gradeFiles, setGradeFiles] = useState(createGradeFilePreview)
    function updateGradeFiles(grade: number, update: (files: GradeFilePreview[]) => GradeFilePreview[]) {
        setGradeFiles(current => ({ ...current, [grade]: update(current[grade] ?? []) }))
    }

    return (
        <TeacherMaterialPreviewContext.Provider value={{ gradeFiles, updateGradeFiles }}>
            {children}
        </TeacherMaterialPreviewContext.Provider>
    )
}

export function useTeacherMaterialPreview() {
    const context = useContext(TeacherMaterialPreviewContext)
    if (!context) throw new Error('TeacherMaterialPreviewProvider is required.')
    return context
}
