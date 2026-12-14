import { useEffect, useState } from 'react'
import { useTeacherClassPreview } from '../classes/components/TeacherClassPreviewProvider'
import { useTeacherStudentPreview } from '../students/components/TeacherStudentPreviewProvider'
import { useTeacherMaterialPreview } from '../materials/components/TeacherMaterialPreviewProvider'
import {
    getTeacherAttendanceClasses,
    type TeacherAttendanceClass,
} from '../classes/attendance/services/teacherAttendanceService'
import { studentRows } from '../students/studentRows'
import { searchText } from '../../../lib/text'

const sections = [
    { label: 'Lịch dạy hôm nay', href: '/teacher-dashboard#lich-day-hom-nay' },
    { label: 'Học sinh cần chú ý', href: '/teacher-dashboard#hoc-sinh-can-chu-y' },
    { label: 'Việc cần làm', href: '/teacher-dashboard#viec-can-lam' },
    { label: 'Chuyên cần tuần này', href: '/teacher-dashboard#chuyen-can-tuan-nay' },
]

export function useTeacherSearch(query: string) {
    const { classes } = useTeacherClassPreview()
    const { newStudents, added } = useTeacherStudentPreview()
    const { gradeFiles } = useTeacherMaterialPreview()
    const [live, setLive] = useState<TeacherAttendanceClass[] | 'failed' | null>(null)
    useEffect(() => {
        const request = new AbortController()
        void getTeacherAttendanceClasses(request.signal).then(
            (data) => {
                if (!request.signal.aborted) setLive(data)
            },
            () => {
                if (!request.signal.aborted) setLive('failed')
            },
        )
        return () => request.abort()
    }, [])
    const matches = (value: string) => searchText(value).includes(query)
    const results = [
        ...(Array.isArray(live) ? live : [])
            .filter((c) => matches(c.name))
            .map((c) => ({
                label: c.name,
                detail: 'Lớp học · Khối ' + c.grade,
                href: '/teacher-classes#lop-hoc/db-' + c.id,
            })),
        ...classes
            .filter((c) => matches(c.title))
            .map((c) => ({
                label: c.title,
                detail: 'Lớp mẫu · Khối ' + c.grade,
                href: '/teacher-classes#lop-hoc/' + c.id,
            })),
        ...studentRows(classes, newStudents, added)
            .filter((r) => matches(r.name) || matches(r.id))
            .map((r) => ({
                label: r.name,
                detail: 'Học sinh mẫu · ' + r.group + ' · ' + r.id,
                href: '/teacher-students?q=' + encodeURIComponent(r.id),
            })),
        ...Object.entries(gradeFiles).flatMap(([grade, docs]) =>
            (docs ?? [])
                .filter((d) => matches(d.name) || matches(d.description))
                .map((d) => ({
                    label: d.name,
                    detail: grade === '0' ? 'Tài liệu chung' : 'Tài liệu · Khối ' + grade,
                    href: '/teacher-materials?q=' + encodeURIComponent(d.name),
                    key: grade + ':' + d.id,
                })),
        ),
        ...sections.filter((s) => matches(s.label)).map((s) => ({ ...s, detail: 'Trang chủ' })),
    ]
    return { results, loading: live === null, failed: live === 'failed' }
}
