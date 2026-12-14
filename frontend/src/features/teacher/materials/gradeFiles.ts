import type { GradeFilePreview } from './types/gradeFilePreview'
import { CENTER_TIME_ZONE } from '../../../lib/date'

export const kinds: Record<string, string> = {
    lesson: 'Bài giảng',
    exercise: 'Bài tập',
    review: 'Đề ôn tập',
    summary: 'Tóm tắt',
    other: 'Tài liệu khác',
}
const number = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 })
export const updatedDate = new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: CENTER_TIME_ZONE,
})
export const updatedTime = new Intl.DateTimeFormat('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: CENTER_TIME_ZONE,
})

export function fileSize(size: number) {
    return size >= 1e6
        ? `${number.format(size / 1e6)} MB`
        : size >= 1e3
          ? `${number.format(size / 1e3)} KB`
          : `${size} B`
}

export function download(doc: GradeFilePreview) {
    const blob =
        doc.file ??
        new Blob([`${doc.name}\n${doc.description}\nLoại: ${kinds[doc.kind]}`], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = doc.file ? doc.name : `${doc.name.replace(/\.[^.]+$/, '')} - mô tả mẫu.txt`
    anchor.click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
