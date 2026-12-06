'use client'

import { useState } from 'react'
import { addCalendarDays, formatCenterDate } from '../../../../../lib/date'
import type { StudentExamListItem } from '../components/StudentExamList'
import { StudentExamOverview } from '../pages/StudentExamOverview'
import type { StatisticsPreview } from '../components/StudentExamStatistics'
import { getStudentExamHomeworkMock } from './studentExamHomeworkMock'

const referenceExams = [
    { title: 'Kiểm tra Chương 2 – Đạo hàm', offset: 0, start: '19:30', end: '21:00', duration: 90, count: 25, state: 'open' },
    { title: 'Kiểm tra nhanh xác suất', offset: 0, start: '21:00', end: '21:30', duration: 30, count: 12, state: 'lobby' },
    { title: 'Kiểm tra Chuyên đề Đạo hàm', offset: 1, start: '19:30', end: '20:30', duration: 60, count: 20, state: 'upcoming' },
    { title: 'Thi thử tốt nghiệp THPT – Số 01', offset: 3, start: '20:00', end: '21:30', duration: 90, count: 50, state: 'upcoming' },
    { title: 'Ôn tập chuyên đề Hàm số', offset: -2, start: '19:30', end: '20:15', duration: 45, count: 20, state: 'submitted' },
    { title: 'Ôn tập giữa kỳ I', offset: -7, start: '07:30', end: '08:30', duration: 60, count: 40, state: 'closed' },
    { title: 'Kiểm tra Chuyên đề Hàm số mũ và logarit', offset: -10, start: '19:00', end: '19:45', duration: 45, count: 18, state: 'submitted' },
    { title: 'Kiểm tra 15 phút – Tích phân', offset: -16, start: '18:30', end: '18:45', duration: 15, count: 8, state: 'submitted' },
] as const

const referenceScores = { average: 8.4, bestRank: '3 / 42', accuracy: 92, trend: [5.3, 6.8, 6.1, 7.45, 8.5] }
const statistics: StatisticsPreview = {
    scores: [7, 7.75, 7.4, 8.15, 8.3, 9.5, 9.15, 8.75].map((score, index) => ({
        attempt_id: index + 1,
        title: 'Kỳ thi mẫu ' + (index + 1),
        submitted_at: '2026-' + ['11-07', '11-14', '11-21', '11-28', '12-05', '12-12', '12-19', '12-26'][index] + 'T19:00:00+07:00',
        score,
        max_score: 10,
    })),
}

export function StudentExamPreview() {
    const [message, setMessage] = useState('')
    const [exams] = useState<StudentExamListItem[]>(() => {
        const today = formatCenterDate(new Date())
        const assessments: StudentExamListItem[] = referenceExams.map((item, index) => {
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
        return [...assessments, ...getStudentExamHomeworkMock()]
    })

    return <StudentExamOverview exams={exams} starting={null} startError={message}
        onEnter={() => setMessage('Đây là bài mẫu của bản xem trước.')}
        onReload={() => setMessage('')} previewScores={referenceScores} statisticsPreview={statistics} />
}
