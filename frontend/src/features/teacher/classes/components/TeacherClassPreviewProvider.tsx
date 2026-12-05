'use client'

import { createContext, useContext, useEffect, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import { useAuthProfile } from '../../../auth/guards/AuthGuard'
import { createGradeFilePreview } from '../files/mock/teacherClassFiles.mock'
import type { GradeFilePreview } from '../files/types/gradeFilePreview'
import { teacherClassesPreview } from '../overview/mock/teacherClassesPreview'
import type { ClassPreview } from '../types/classPreview'

const TeacherClassPreviewContext = createContext<{
    classes: ClassPreview[]
    setClasses: Dispatch<SetStateAction<ClassPreview[]>>
    gradeFiles: Partial<Record<number, GradeFilePreview[]>>
    updateGradeFiles: (grade: number, update: (files: GradeFilePreview[]) => GradeFilePreview[]) => void
} | null>(null)

export function TeacherClassPreviewProvider({ children }: { children: ReactNode }) {
    const profile = useAuthProfile()
    const storageKey = profile ? `vision-teacher-class-preview-v1:${profile.id}` : undefined
    const [classes, setClasses] = useState<ClassPreview[]>(() => {
        if (!storageKey || typeof window === 'undefined') return teacherClassesPreview
        try {
            const saved = window.sessionStorage.getItem(storageKey)
            const parsed: unknown = saved ? JSON.parse(saved) : undefined
            return Array.isArray(parsed) && parsed.every(entry => entry && typeof entry.id === 'string' && typeof entry.title === 'string')
                ? parsed as ClassPreview[]
                : teacherClassesPreview
        } catch {
            return teacherClassesPreview
        }
    })
    const [gradeFiles, setGradeFiles] = useState(createGradeFilePreview)

    function updateGradeFiles(grade: number, update: (files: GradeFilePreview[]) => GradeFilePreview[]) {
        setGradeFiles(current => ({ ...current, [grade]: update(current[grade] ?? []) }))
    }

    useEffect(() => {
        if (!storageKey || classes === teacherClassesPreview) return
        try {
            window.sessionStorage.setItem(storageKey, JSON.stringify(classes))
        } catch {
            // When storage is unavailable, page navigation still shares the in-memory preview.
        }
    }, [classes, storageKey])

    return <TeacherClassPreviewContext.Provider value={{ classes, setClasses, gradeFiles, updateGradeFiles }}>
        {children}
    </TeacherClassPreviewContext.Provider>
}

export function useTeacherClassPreview() {
    const context = useContext(TeacherClassPreviewContext)
    if (!context) throw new Error('TeacherClassPreviewProvider is required for teacher class previews.')
    return context
}
