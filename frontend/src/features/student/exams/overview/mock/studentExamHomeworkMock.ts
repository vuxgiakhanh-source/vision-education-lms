import { addCalendarDays, formatCenterDate } from '../../../../../lib/date'
import type { StudentExamListItem } from '../components/StudentExamList'

export function getStudentExamHomeworkMock(): StudentExamListItem[] {
    const today = formatCenterDate(new Date())
    return ([
        { id: -1, title: 'Luyện tập giới hạn và liên tục (mẫu)', startsIn: -2, endsIn: 2, questionCount: 18, state: 'in_progress' },
        { id: -2, title: 'Bài tập Chương 2 – Đạo hàm (mẫu)', startsIn: -1, endsIn: 4, questionCount: 15, state: 'open' },
    ] as const).map(item => ({
        exam_id: item.id,
        title: item.title,
        opens_at: `${addCalendarDays(today, item.startsIn)}T08:00:00`,
        closes_at: `${addCalendarDays(today, item.endsIn)}T23:59:00`,
        duration_minutes: 45,
        question_count: item.questionCount,
        state: item.state,
        kind: 'homework',
        receipt_code: null,
        attempt_id: null,
    }))
}
