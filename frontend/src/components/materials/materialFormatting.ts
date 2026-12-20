import { CENTER_TIME_ZONE } from '../../lib/date'

export const kinds: Record<string, string> = {
    lesson: 'Bài giảng',
    exercise: 'Bài tập',
    review: 'Đề ôn tập',
    summary: 'Tóm tắt',
    other: 'Tài liệu khác',
}

const number = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 })
export const updatedDate = new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit', month: '2-digit', year: 'numeric', timeZone: CENTER_TIME_ZONE,
})
export const updatedTime = new Intl.DateTimeFormat('vi-VN', {
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: CENTER_TIME_ZONE,
})

export function fileSize(size: number) {
    if (size >= 1e6) return `${number.format(size / 1e6)} MB`
    if (size >= 1e3) return `${number.format(size / 1e3)} KB`
    return `${size} B`
}

export function materialFolders(week: number | null, topic: string | null, reference: boolean): string[] {
    return [
        ...(week === null ? [] : [`week:${week}`]),
        ...(topic ? [`topic:${topic}`] : []),
        ...(reference ? ['reference'] : []),
    ]
}
