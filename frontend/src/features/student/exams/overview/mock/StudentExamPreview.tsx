'use client'

import { useState } from 'react'
import { addCalendarDays, formatCenterDate } from '../../../../../lib/date'
import { StudentExamOverview, type StudentExamListItem } from '../pages/StudentExamOverview'

const referenceExams = [
    { title: 'Kiểm tra Chương 2 – Đạo hàm', offset: 0, start: '19:30', end: '21:00', duration: 90, count: 25, state: 'open' },
    { title: 'Kiểm tra Chuyên đề Đạo hàm', offset: 1, start: '19:30', end: '20:30', duration: 60, count: 20, state: 'upcoming' },
    { title: 'Thi thử tốt nghiệp THPT – Số 01', offset: 3, start: '20:00', end: '21:30', duration: 90, count: 50, state: 'upcoming' },
    { title: 'Ôn tập chuyên đề Hàm số', offset: -2, start: '19:30', end: '20:15', duration: 45, count: 20, state: 'submitted' },
    { title: 'Ôn tập giữa kỳ I', offset: -7, start: '07:30', end: '08:30', duration: 60, count: 40, state: 'closed' },
] as const

const referenceScores = { average: 8.4, bestRank: '3 / 42', accuracy: 92, trend: [5.3, 6.8, 6.1, 7.45, 8.5] }

export function StudentExamPreview() {
    const [message, setMessage] = useState('')
    const [exams] = useState<StudentExamListItem[]>(() => {
        const today = formatCenterDate(new Date())
        return referenceExams.map((item, index) => {
            const date = addCalendarDays(today, item.offset)
            return {
                exam_id: index + 1,
                title: item.title,
                opens_at: `${date}T${item.start}:00`,
                closes_at: `${date}T${item.end}:00`,
                duration_minutes: item.duration,
                question_count: item.count,
                state: item.state,
                receipt_code: null,
                attempt_id: null,
            }
        })
    })

    return <StudentExamOverview exams={exams} starting={null} startError={message}
        onEnter={() => setMessage('Đây là kỳ thi mẫu của bản xem trước.')}
        onReload={() => setMessage('')} previewScores={referenceScores} />
}
