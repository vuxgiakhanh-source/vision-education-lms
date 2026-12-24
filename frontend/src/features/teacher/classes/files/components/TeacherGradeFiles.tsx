import { RetryButton } from '../../../../../components/RetryButton'
import { useLiveRevision } from '../../../../../lib/useLiveRevision'
import { useEffect, useState } from 'react'
import { useTeacherFolders } from '../../../materials/components/TeacherFolders'
import { getGradeMaterials, gradeMaterialActions } from '../../../materials/services/teacherMaterialService'
import type { GradeFilePreview } from '../../../materials/types/gradeFilePreview'
import { getTeacherClassAttendanceSchedule } from '../../attendance/services/teacherAttendanceService'
import { TeacherClassFiles, type LessonTopic } from './TeacherClassFiles'

/** Tab Tài liệu của lớp thật: kho dùng chung cả khối, danh sách buổi lấy theo lịch của lớp đang mở. */
export function TeacherGradeFiles({ classId, grade }: { classId: number; grade: number }) {
    const folders = useTeacherFolders('documents', grade)
    const [data, setData] = useState<{ files: GradeFilePreview[]; lessons: LessonTopic[] }>()
    const [failed, setFailed] = useState(false)
    const [revision, setRevision] = useState(0)
    const live = useLiveRevision(true, 'materials', 'schedule')
    useEffect(() => {
        const controller = new AbortController()
        Promise.all([
            getGradeMaterials(grade, controller.signal),
            getTeacherClassAttendanceSchedule(classId, controller.signal),
        ]).then(([files, schedule]) => {
            if (!controller.signal.aborted) {
                setFailed(false)
                setData({ files, lessons: schedule.sessions })
            }
        }).catch(() => {
            if (!controller.signal.aborted) setFailed(true)
        })
        return () => controller.abort()
    }, [classId, grade, revision, live])

    function refresh() {
        setFailed(false)
        setRevision(value => value + 1)
    }

    if (failed) return <p className="class-card" role="alert">Không tải được tài liệu.{' '}
        <RetryButton onClick={refresh} />
    </p>
    if (!data) return <p className="class-card" role="status">Đang tải tài liệu…</p>
    const files = data.files.map(file => ({
        ...file, folders: [...file.folders, ...folders.ancestors(file.id, String(grade))],
    }))
    return <TeacherClassFiles grade={grade} active classTree={{ custom: folders.options, editor: folders.control }}
        assign={(ids, done) => folders.picker(ids, String(grade), done)}
        source={{ files, lessons: data.lessons, ...gradeMaterialActions(grade, refresh) }} />
}
