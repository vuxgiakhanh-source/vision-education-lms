'use client'

import Link from 'next/link'
import { BookOpen, ClipboardList, FileText, Layers } from 'lucide-react'
import { TeacherMaterialLibrary } from '../components/TeacherMaterialLibrary'
import { TeacherPaperBank } from '../components/TeacherPaperBank'
import { TeacherQuestionBank } from '../components/TeacherQuestionBank'
import s from '../TeacherMaterials.module.css'

const tabs = [
    ['documents', 'Tài liệu giảng dạy', BookOpen],
    ['papers', 'Kho đề thi', ClipboardList],
    ['questions', 'Ngân hàng câu hỏi', Layers],
] as const

export function TeacherMaterialsPage({ tab, initialQuery = '' }: { tab: (typeof tabs)[number][0]; initialQuery?: string }) {
    return (
        <main className={'teacher-reference-main ' + s.page}>
            <header className={s.banner}>
                <FileText aria-hidden="true" />
                <h1>Tài liệu</h1>
            </header>
            <nav className={s.tabs} aria-label="Kho tài liệu">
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
            <div hidden={tab !== 'questions'}>
                <TeacherQuestionBank />
            </div>
            {tab === 'documents' && <TeacherMaterialLibrary key={initialQuery} initialQuery={initialQuery} />}
        </main>
    )
}
