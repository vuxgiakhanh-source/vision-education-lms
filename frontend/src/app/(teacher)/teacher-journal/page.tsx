'use client'

import { Suspense } from 'react'
import { Journal } from '../../../features/admin/pages/Journal'
import '../../../features/admin/pages/admin.css'

export default function TeacherJournalPage() {
    return (
        <div className="admin p-4" data-screen="journal">
            <Suspense fallback={<p role="status">Đang tải nhật ký…</p>}>
                <Journal root={false} refresh={0} />
            </Suspense>
        </div>
    )
}
