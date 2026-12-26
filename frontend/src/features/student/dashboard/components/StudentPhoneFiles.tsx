import { useState } from 'react'
import { StudentPhoneFileRow } from '../../materials/components/StudentPhoneFileRow'
import { downloadStudentMaterial, type StudentMaterial } from '../../materials/services/studentMaterialService'

/** Các dòng tệp trong một thẻ trên điện thoại, mỗi lúc tải một tệp. */
export function StudentPhoneFiles({ files, showLesson, onDocumentDetails }: {
  files: StudentMaterial[]
  showLesson?: boolean
  onDocumentDetails: (detail: { title: string; copy: string }) => void
}) {
  const [downloading, setDownloading] = useState<number>()
  const [failedFile, setFailedFile] = useState('')

  async function download(file: StudentMaterial) {
    setDownloading(file.id)
    setFailedFile('')
    try { await downloadStudentMaterial(file) }
    catch { setFailedFile(file.name) }
    finally { setDownloading(undefined) }
  }

  return <>
    {failedFile && <li role="alert" className="px-4 py-3 text-[13.5px] text-[#a3263f]">Không tải được {failedFile}. Em thử lại nhé.</li>}
    {files.map(file => {
      const lesson = file.teaching_week === null ? undefined : `Buổi ${file.teaching_week}`
      return <StudentPhoneFileRow key={file.id} file={file} label={showLesson ? lesson : undefined} downloading={downloading === file.id} busy={downloading !== undefined}
        onDownload={() => void download(file)}
        onOpen={() => onDocumentDetails({ title: file.name, copy: [file.description || 'Chưa có mô tả.', lesson, file.topic].filter(Boolean).join(' · ') })} />
    })}
  </>
}
