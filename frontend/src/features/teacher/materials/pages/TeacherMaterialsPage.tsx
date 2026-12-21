'use client'

import { TeacherPracticeCalendar } from '../components/TeacherPracticeCalendar'
import Link from 'next/link'
import { Bookmark, BookOpen, ClipboardList, FileText, Layers } from 'lucide-react'
import { TeacherClassificationPrompt } from '../components/TeacherClassificationPrompt'
import { TeacherMaterialLibrary } from '../components/TeacherMaterialLibrary'
import { TeacherPaperBank } from '../components/TeacherPaperBank'
import { TeacherQuestionBank } from '../components/TeacherQuestionBank'
import s from '../TeacherMaterials.module.css'
import '../../../../components/materials/MaterialWorkspace.css'

const tabs = [
    ['documents', 'Tài liệu giảng dạy', BookOpen],
    ['reference', 'Tài liệu tham khảo', Bookmark],
    ['papers', 'Kho đề thi', ClipboardList],
    ['questions', 'Ngân hàng câu hỏi', Layers],
] as const

export function TeacherMaterialsPage({ tab, initialQuery = '' }: { tab: (typeof tabs)[number][0]; initialQuery?: string }) {
    return (
        <main className={'teacher-reference-main ' + s.page}>
            <header className={s.banner}>
                <FileText aria-hidden="true" />
                <h1>Tài liệu</h1>
                <div className={s.bannerAction}>
                    <TeacherPracticeCalendar />
                    <TeacherClassificationPrompt />
                </div>
            </header>
            <nav className="materials-tabs" aria-label="Kho tài liệu">
                {tabs.map(([key, label, Icon]) => (
                    <Link
                        key={key}
                        scroll={false}
                        aria-current={tab === key ? 'page' : undefined}
                        href={key === 'documents' ? '/teacher-materials' : '/teacher-materials?tab=' + key}
                    >
                        <Icon size={21} aria-hidden="true" />
                        {label}
                    </Link>
                ))}
            </nav>
            {tab === 'papers' && <TeacherPaperBank />}
            {tab === 'questions' && <TeacherQuestionBank />}
            {(tab === 'documents' || tab === 'reference') && <TeacherMaterialLibrary key={tab + initialQuery} initialQuery={initialQuery} referenceOnly={tab === 'reference'} />}
        </main>
    )
}
