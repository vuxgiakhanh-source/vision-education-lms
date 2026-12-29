'use client'

import { MaterialTabs, type TeacherMaterialTab } from '../../../../components/materials/MaterialTabs'
import { FileText } from 'lucide-react'
import { TeacherClassificationPrompt } from '../components/TeacherClassificationPrompt'
import { TeacherMaterialLibrary } from '../components/TeacherMaterialLibrary'
import { TeacherPaperBank } from '../components/TeacherPaperBank'
import { TeacherQuestionBank } from '../components/TeacherQuestionBank'
import s from '../teacherMaterialsClasses'
import { teacherReferenceMain } from '../../../../components/layout/teacher/teacherShellClasses'

export function TeacherMaterialsPage({ tab, initialQuery = '' }: { tab: TeacherMaterialTab; initialQuery?: string }) {
    return (
        <main className={`${teacherReferenceMain} ${s.page}`}>
            <header className={s.banner}>
                <FileText aria-hidden="true" />
                <h1>Tài liệu</h1>
                {(tab === 'papers' || tab === 'questions') && <div className={s.bannerAction}>
                    <TeacherClassificationPrompt />
                </div>}
            </header>
            <MaterialTabs role="teacher" tab={tab} />
            {tab === 'papers' && <TeacherPaperBank />}
            {tab === 'questions' && <TeacherQuestionBank />}
            {(tab === 'documents' || tab === 'reference') && <TeacherMaterialLibrary key={tab + initialQuery} initialQuery={initialQuery} referenceOnly={tab === 'reference'} />}
        </main>
    )
}
