import { useAuthProfile } from '../../auth/guards/AuthGuard'
import { useEffect, useState } from 'react'
import { getTeacherAttendanceClasses } from '../classes/attendance/services/teacherAttendanceService'
import { getGradeMaterials } from '../materials/services/teacherMaterialService'
import { directory } from '../students/services/studentDirectoryService'
import { searchText } from '../../../lib/text'
import { useLiveRevision } from '../../../lib/useLiveRevision'

const sections = [
    { label: 'Lịch dạy hôm nay', href: '/teacher-dashboard#lich-day-hom-nay' },
    { label: 'Học sinh cần chú ý', href: '/teacher-dashboard#hoc-sinh-can-chu-y' },
    { label: 'Chuyên cần tuần này', href: '/teacher-dashboard#chuyen-can-tuan-nay' },
]

const grades = [10, 11, 12]
// Gõ một chữ cái có thể khớp cả trăm em; chỉ cần vài dòng đầu để cô gõ tiếp cho rõ.
const STUDENT_LIMIT = 20

async function loadAll(signal: AbortSignal) {
    const [classes, students, materials] = await Promise.allSettled([
        getTeacherAttendanceClasses(signal),
        directory(signal),
        Promise.all(grades.map(async (grade) => (await getGradeMaterials(grade, signal)).map((doc) => ({ ...doc, grade })))),
    ])
    return {
        classes: classes.status === 'fulfilled' ? classes.value : [],
        students: students.status === 'fulfilled' ? students.value : [],
        materials: materials.status === 'fulfilled' ? materials.value.flat() : [],
        failed: [classes, students, materials].some((part) => part.status === 'rejected'),
    }
}

export function useTeacherSearch(query: string) {
    const work = useAuthProfile()?.role === 'teaching_assistant'
        ? { label: 'Chấm công tháng này', href: '/teacher-dashboard#cham-cong' }
        : { label: 'Việc cần làm', href: '/teacher-dashboard#viec-can-lam' }
    const [live, setLive] = useState<Awaited<ReturnType<typeof loadAll>>>()
    const revision = useLiveRevision(true, 'directory', 'classes', 'materials')
    useEffect(() => {
        const request = new AbortController()
        void loadAll(request.signal).then((data) => {
            if (!request.signal.aborted) setLive(data)
        })
        return () => request.abort()
    }, [revision])
    const matches = (value: string) => searchText(value).includes(query)
    const results = [
        ...(live?.classes ?? [])
            .filter((c) => matches(c.name))
            .map((c) => ({
                label: c.name,
                detail: 'Lớp học · Khối ' + c.grade,
                href: '/teacher-classes#lop-hoc/db-' + c.id,
            })),
        ...(live?.students ?? [])
            .filter((r) => matches(r.name) || matches(r.id) || matches(r.profile?.phone ?? ''))
            .slice(0, STUDENT_LIMIT)
            .map((r) => ({
                label: r.name,
                detail: 'Học sinh · ' + r.group + ' · ' + (r.profile?.phone ?? r.id),
                href: '/teacher-students?q=' + encodeURIComponent(r.profile?.phone ?? r.id),
            })),
        ...(live?.materials ?? [])
            .filter((d) => matches(d.name) || matches(d.description))
            .map((d) => ({
                label: d.name,
                detail: 'Tài liệu · Khối ' + d.grade,
                href: '/teacher-materials?q=' + encodeURIComponent(d.name),
                key: 'material:' + d.id,
            })),
        ...[...sections, work].filter((s) => matches(s.label)).map((s) => ({ ...s, detail: 'Trang chủ' })),
    ]
    return { results, loading: !live, failed: live?.failed ?? false }
}
