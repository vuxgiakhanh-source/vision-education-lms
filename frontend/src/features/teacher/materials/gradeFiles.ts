import { downloadBlob } from '../../../lib/downloadBlob'
import type { GradeFilePreview } from './types/gradeFilePreview'
import { kinds } from '../../../components/materials/materialFormatting'

export { kinds, updatedDate, updatedTime, fileSize } from '../../../components/materials/materialFormatting'

export function download(doc: GradeFilePreview) {
    const blob =
        doc.file ??
        new Blob([`${doc.name}\n${doc.description}\nLoại: ${kinds[doc.kind]}`], { type: 'text/plain;charset=utf-8' })
    downloadBlob(blob, doc.file ? doc.name : `${doc.name.replace(/\.[^.]+$/, '')} - mô tả mẫu.txt`, 10_000)
}
