'use client'

import Link from 'next/link'
import { useTeacherAccess } from '../../../components/layout/teacher/TeacherAccess'
import { Suspense } from 'react'
import { Journal } from '../../../features/admin/pages/Journal'
import '../../../features/admin/pages/admin.css'

export default function TeacherJournalPage() {
    const access = useTeacherAccess()
    if (access === undefined) return <p role="status" className="p-6">Đang kiểm tra quyền…</p>
    if (!access?.journal) return <main className="p-6">
        <p role="alert">{access ? 'Bạn chưa được cấp quyền xem nhật ký.' : 'Chưa tải được quyền truy cập. Đang thử lại…'}</p>
        <Link className="text-blue-700 underline" href="/teacher-dashboard">Về trang chủ</Link>
    </main>
    return (
        <div className="admin p-4" data-screen="journal">
            <Suspense fallback={<p role="status">Đang tải nhật ký…</p>}>
                <Journal root={false} refresh={0} />
            </Suspense>
        </div>
    )
}
