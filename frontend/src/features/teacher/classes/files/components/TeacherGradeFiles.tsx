import { useEffect, useState } from 'react'
import {
    deleteMaterial, downloadMaterial, getGradeMaterials, materialError, saveMaterialDescription, uploadMaterial,
} from '../../../materials/services/teacherMaterialService'
import type { GradeFilePreview } from '../../../materials/types/gradeFilePreview'
import { getTeacherClassAttendanceSchedule } from '../../attendance/services/teacherAttendanceService'
import { TeacherClassFiles, type LessonTopic } from './TeacherClassFiles'

/** Tab Tài liệu của lớp thật: kho dùng chung cả khối, danh sách buổi lấy theo lịch của lớp đang mở. */
export function TeacherGradeFiles({ classId, grade }: { classId: number; grade: number }) {
    const [data, setData] = useState<{ files: GradeFilePreview[]; lessons: LessonTopic[] }>()
    const [failed, setFailed] = useState(false)
    const [revision, setRevision] = useState(0)
    useEffect(() => {
        const controller = new AbortController()
        Promise.all([
            getGradeMaterials(grade, controller.signal),
            getTeacherClassAttendanceSchedule(classId, controller.signal),
        ]).then(([files, schedule]) => {
            if (!controller.signal.aborted) setData({ files, lessons: schedule.sessions })
        }).catch(() => {
            if (!controller.signal.aborted) setFailed(true)
        })
        return () => controller.abort()
    }, [classId, grade, revision])

    function refresh() {
        setFailed(false)
        setRevision(value => value + 1)
    }

    if (failed) return <p className="class-card" role="alert">Không tải được tài liệu.{' '}
        <button type="button" className="underline" onClick={refresh}>Thử lại</button>
    </p>
    if (!data) return <p className="class-card" role="status">Đang tải tài liệu…</p>
    return <TeacherClassFiles grade={grade} active source={{
        ...data,
        async upload(files, fields) {
            let done = 0
            try {
                for (const file of files) {
                    await uploadMaterial(grade, file, fields)
                    done += 1
                }
            } catch (error) {
                const reason = materialError(error, 'Chưa xác nhận được kết quả. Kiểm tra kết nối rồi bấm thêm lại.')
                return `${files[done].name}: ${reason}${done ? ` Đã thêm ${done}/${files.length} tệp; bấm lại sẽ không tạo bản trùng.` : ''}`
            } finally {
                if (done) refresh()
            }
        },
        async save(doc, description) {
            try {
                await saveMaterialDescription(doc.id, description, doc.description)
                refresh()
            } catch (error) {
                return materialError(error, 'Chưa lưu được mô tả. Kiểm tra kết nối rồi thử lại.')
            }
        },
        async remove(doc) {
            try {
                await deleteMaterial(doc.id)
                refresh()
            } catch (error) {
                return materialError(error, 'Chưa xóa được tài liệu. Kiểm tra kết nối rồi thử lại.')
            }
        },
        async download(doc) {
            try {
                await downloadMaterial(doc)
            } catch {
                // Lỗi của yêu cầu tải tệp trả về dạng Blob nên không đọc được lời giải thích ở đây.
                return `Không tải được ${doc.name}. Tải lại trang rồi thử lại.`
            }
        },
    }} />
}
