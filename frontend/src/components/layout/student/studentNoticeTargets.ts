import type { Notice } from '../NotificationHistory'

export type StudentNotice = Notice & { path: string }

// Đề cô giao và kỳ thi cùng topic exams. Đường dẫn mới xác định đúng tab.
export function destination(item: Notice): StudentNotice[] {
  if (item.is_read) return []
  const path = item.href?.split(/[?#]/, 1)[0]
  if (!path || !['/student-exams', '/student-practice', '/student-materials', '/student-schedule'].includes(path)) return []
  return [{ ...item, path }]
}

export function practiceMatches(item: Notice, title: string) {
  const body = item.body ?? ''
  const detail = body.lastIndexOf(' · ')
  return body === title || (detail > 0 && body.slice(0, detail) === title)
}

export function fileMatches(item: Notice, file: { name: string; teaching_week: number | null }) {
  const week = item.href?.split('?week=')[1]
  if (week && String(file.teaching_week) !== week) return false
  return item.body === file.name || item.body === file.name.replace(/\.(pdf|docx?|pptx?|xlsx?|png|jpe?g)$/i, '')
}
