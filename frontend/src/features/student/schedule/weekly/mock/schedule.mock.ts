import type { WeeklyPreview } from '../types/weeklyScheduleTypes'

export const weeklyPreview: WeeklyPreview = {
    weekStart: '2026-11-16',
    today: '2026-11-21',
    grade: 12,
    upcoming: {
        grade: 12,
        topic: 'Luyện tập ứng dụng đạo hàm',
        starts_at: '2026-11-23T18:00:00+07:00',
        ends_at: '2026-11-23T21:00:00+07:00',
    },
    sessions: [
        {
            id: 'tuesday-morning',
            date: '2026-11-17',
            shift: 'morning',
            className: 'Toán 12',
            topic: 'Khảo sát hàm số',
        },
        {
            id: 'saturday-morning',
            date: '2026-11-21',
            shift: 'morning',
            className: 'Toán 12A',
            label: 'Tuần 17',
            topic: 'Luyện tập ứng dụng đạo hàm',
            status: 'mine',
        },
        {
            id: 'saturday-afternoon',
            date: '2026-11-21',
            shift: 'afternoon',
            className: 'Toán 12',
            topic: 'Vectơ trong không gian',
        },
        {
            id: 'sunday-morning',
            date: '2026-11-22',
            shift: 'morning',
            className: 'Toán 12B',
            label: 'Tuần 17',
            topic: 'Luyện tập ứng dụng đạo hàm',
            status: 'transferred',
        },
    ],
}
