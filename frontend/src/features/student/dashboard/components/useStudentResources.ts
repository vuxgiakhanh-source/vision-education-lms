import { useEffect, useState } from 'react'
import { useLiveRevision } from '../../../../lib/useLiveRevision'
import { watchStudentExams } from '../../exams/room/services/watchStudentExams'
import type { StudentExam } from '../../exams/room/types/studentExamRoomTypes'
import { getStudentMaterials, type StudentMaterial } from '../../materials/services/studentMaterialService'

/** Tài liệu mới cập nhật và bài được giao trên Trang chủ. */
export function useStudentResources(scope: 'homework' | 'assigned') {
  const [files, setFiles] = useState<StudentMaterial[] | 'failed'>()
  const [grade, setGrade] = useState<number | null>(null)
  const [exams, setExams] = useState<StudentExam[] | 'failed'>()
  const materialsRevision = useLiveRevision(true, 'materials', 'classes')
  const examRevision = useLiveRevision(true, 'exams', 'scores', 'personal', 'schedule')

  useEffect(() => {
    let request: AbortController | undefined
    function refresh() {
      if (document.hidden) return
      request?.abort()
      request = new AbortController()
      const { signal } = request
      void getStudentMaterials(signal).then(({ grade: ownGrade, materials }) => {
        if (signal.aborted) return
        setGrade(ownGrade)
        setFiles([...materials].sort((a, b) => b.updated_at.localeCompare(a.updated_at)))
      }).catch(() => { if (!signal.aborted) setFiles('failed') })
    }
    refresh()
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('online', refresh)
    const timer = window.setInterval(refresh, 90_000)
    return () => {
      request?.abort()
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('online', refresh)
      window.clearInterval(timer)
    }
  }, [materialsRevision])

  useEffect(() => watchStudentExams(scope, setExams, () => setExams('failed')), [scope, examRevision])

  return { files, grade, exams }
}
