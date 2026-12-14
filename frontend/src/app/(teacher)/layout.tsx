import { TeacherMaterialPreviewProvider } from '../../features/teacher/materials/components/TeacherMaterialPreviewProvider'
import { TeacherStudentPreviewProvider } from '../../features/teacher/students/components/TeacherStudentPreviewProvider'
import type { ReactNode } from 'react'
import { TeacherDashboardLayout } from '../../components/layout/teacher/TeacherDashboardLayout'
import { AuthGuard } from '../../features/auth/guards/AuthGuard'
import { TeacherClassPreviewProvider } from '../../features/teacher/classes/components/TeacherClassPreviewProvider'
import '../../components/layout/teacher/TeacherShell.css'

export default function TeacherLayout({ children }: { children: ReactNode }) {
    return (
        <AuthGuard requiredRole="teacher">
            <TeacherClassPreviewProvider>
                <TeacherStudentPreviewProvider>
                    <TeacherMaterialPreviewProvider>
                        <TeacherDashboardLayout>{children}</TeacherDashboardLayout>
                    </TeacherMaterialPreviewProvider>
                </TeacherStudentPreviewProvider>
            </TeacherClassPreviewProvider>
        </AuthGuard>
    )
}
