import { RetryButton } from '../../../../../components/RetryButton'
import { useLiveRevision } from '../../../../../lib/useLiveRevision'
import { useEffect, useState } from 'react'
import { addClassStudents, getClassStudents } from '../services/classStudentsService'
import { TeacherClassStudents } from './TeacherClassStudents'

export function TeacherOfficialRoster({ classId, onChange }: { classId: number; onChange: () => void }) {
    const [roster, setRoster] = useState<Awaited<ReturnType<typeof getClassStudents>>>()
    const [revision, setRevision] = useState(0)
    const live = useLiveRevision(true, 'classes', 'directory', 'reports')
    const [failed, setFailed] = useState(false)
    useEffect(() => {
        const controller = new AbortController()
        getClassStudents(classId, controller.signal).then(data => {
            if (controller.signal.aborted) return
            setFailed(false)
            setRoster(data)
        }).catch(() => {
            if (!controller.signal.aborted) setFailed(true)
        })
        return () => controller.abort()
    }, [classId, revision, live])

    function refresh() {
        setRevision(value => value + 1)
        onChange()
    }

    const warning = failed && <p className="class-card" role="alert">
        {roster ? 'Chưa cập nhật được danh sách học sinh. Đang hiển thị dữ liệu lần tải trước.' : 'Không tải được danh sách học sinh.'}{' '}
        <RetryButton onClick={refresh} />
    </p>
    if (!roster) return warning || <p className="class-card" role="status">Đang tải danh sách học sinh…</p>
    return <>{warning}<TeacherClassStudents {...roster} total={roster.students.length} onRefresh={refresh}
        onAdd={async keys => {
            const students = roster.available.filter(s => keys.includes(s.key))
                .map(({ student_id, version }) => ({ student_id, version }))
            await addClassStudents(classId, students)
            refresh()
        }} /></>
}
