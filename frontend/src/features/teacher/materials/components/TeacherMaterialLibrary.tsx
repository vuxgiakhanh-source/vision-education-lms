import { RetryButton } from '../../../../components/RetryButton'
import { workspaceContainer } from '../../../../components/materials/materialWorkspace'
import { useTeacherFolders } from './TeacherFolders'
import { useLiveRevision } from '../../../../lib/useLiveRevision'
import { useEffect, useState } from 'react'
import { TeacherClassFiles, type LessonTopic } from '../../classes/files/components/TeacherClassFiles'
import { getTeacherClassAttendanceSchedule } from '../../classes/attendance/services/teacherAttendanceService'
import { getClasses } from '../../classes/overview/services/teacherClassesService'
import { getGradeMaterials, gradeMaterialActions } from '../services/teacherMaterialService'
import type { GradeFilePreview } from '../types/gradeFilePreview'

const grades = [10, 11, 12]

export function TeacherMaterialLibrary({ initialQuery, referenceOnly = false }: {
    initialQuery: string
    referenceOnly?: boolean
}) {
    const [grade, setGrade] = useState(referenceOnly || initialQuery ? 0 : 12)
    const [files, setFiles] = useState<GradeFilePreview[]>()
    const [lessons, setLessons] = useState<LessonTopic[]>([])
    const [failed, setFailed] = useState(false)
    const [revision, setRevision] = useState(0)
    const folders = useTeacherFolders('documents', grade, !referenceOnly)
    const live = useLiveRevision(true, 'materials')

    useEffect(() => {
        const controller = new AbortController()
        let request: AbortController | undefined
        function refreshFiles() {
            if (document.hidden) return
            request?.abort()
            request = new AbortController()
            const { signal } = request
            Promise.all(grades.map(id => getGradeMaterials(id, signal))).then(result => {
                if (signal.aborted) return
                setFiles(result.flat())
                setFailed(false)
            }, () => {
                if (!signal.aborted) setFailed(true)
            })
        }

        refreshFiles()
        document.addEventListener('visibilitychange', refreshFiles, { signal: controller.signal })
        window.addEventListener('online', refreshFiles, { signal: controller.signal })
        const timer = window.setInterval(refreshFiles, 90_000)
        return () => {
            controller.abort()
            request?.abort()
            window.clearInterval(timer)
        }
    }, [revision, live])

    useEffect(() => {
        if (!grade || referenceOnly) return
        const controller = new AbortController()
        const { signal } = controller
        void getClasses(signal).then(async classes => {
            const classroom = classes.filter(item => item.grade === grade && item.status !== 'ended')
                .sort((a, b) => b.lessons - a.lessons)[0]
            if (!classroom || signal.aborted) return
            const schedule = await getTeacherClassAttendanceSchedule(classroom.id, signal)
            if (!signal.aborted) setLessons(schedule.sessions)
        }).catch(() => {
            // File tags still provide folders when the class schedule cannot be loaded.
        })
        return () => controller.abort()
    }, [grade, referenceOnly])

    function refresh() {
        setFailed(false)
        setRevision(value => value + 1)
    }

    function selectGrade(next: number) {
        if (next === grade) return
        setLessons([])
        setGrade(next)
    }

    const libraryFiles = files?.filter(file => !referenceOnly || file.folders.includes('reference'))
    const selectedFiles = libraryFiles?.filter(file => !grade || file.grade === grade) ?? []
    const status = failed ? <p role="alert" className="class-empty">
        {files ? 'Không cập nhật được kho. Đang hiển thị danh sách đã tải.' : 'Không tải được tài liệu.'}{' '}
        <RetryButton onClick={refresh} />
    </p> : !files ? <p className="class-empty" role="status">Đang tải tài liệu…</p> : undefined

    return <div className={'teacher-material-files [&_button:disabled]:opacity-60 [&_button:disabled]:cursor-default! ' + workspaceContainer}>
        <TeacherClassFiles key={grade} grade={grade} active initialQuery={initialQuery} status={status}
            library={{
                grades: grades.map(id => ({ id, count: libraryFiles?.filter(file => file.grade === id).length })),
                onSelectGrade: selectGrade,
                editor: !referenceOnly && folders.control,
                custom: referenceOnly ? [] : folders.options.map(item => !grade && item.depth === 1
                    ? { ...item, name: `Khối ${item.grade} · ${item.name}` } : item),
                referenceOnly,
            }}
            assign={(ids, done) => {
                if (referenceOnly) return null
                const grades = new Set(selectedFiles.filter(f => ids.includes(f.id)).map(f => f.grade))
                return grades.size === 1 ? folders.picker(ids, String([...grades][0]), done) : null
            }}
            source={{ files: selectedFiles.map(file => ({
                ...file, folders: [...file.folders, ...folders.ancestors(file.id, String(file.grade))],
            })), lessons, ...gradeMaterialActions(grade, refresh) }} />
    </div>
}
