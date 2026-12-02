export const teacherMetrics = [
    { key: 'classes', label: 'Lớp đang quản lý', value: '8', tone: 'violet' },
    { key: 'sessions', label: 'Buổi dạy hôm nay', tone: 'sky' },
    { key: 'students', label: 'Học sinh cần chú ý', value: '5', tone: 'amber' },
    { key: 'attendance', label: 'Tỷ lệ chuyên cần', value: '95%', tone: 'green' },
] as const

export const studentsToWatch = [
    { name: 'Nguyễn Minh An', group: 'Toán 12A', reason: 'Vắng 2 buổi liên tiếp' },
    { name: 'Trần Linh Chi', group: 'Toán 12B', reason: 'Vắng 3 buổi trong tháng' },
    { name: 'Lê Hương Giang', group: 'Toán 11C', reason: 'Vắng 3 buổi liên tiếp' },
    { name: 'Phạm Minh Khang', group: 'Toán 12A', reason: 'Vắng 2 buổi trong tháng' },
    { name: 'Vũ Bảo Ngọc', group: 'Toán 12B', reason: 'Vắng 2 buổi liên tiếp' },
]

export const teacherTasks = [
    { id: 'attendance', title: 'Xác nhận điểm danh buổi 4 (12B)', color: '#ffb527' },
    { id: 'resources', title: 'Đăng tài liệu ôn tập học kỳ I (12A, 12B)', color: '#29ba86' },
    { id: 'questions', title: 'Phản hồi câu hỏi của học sinh', color: '#237bd2', badge: '3 câu hỏi' },
]

export const attendanceByClass = {
    all: { present: 258, excused: 8, absent: 6 },
    '12A': { present: 34, excused: 1, absent: 1 },
    '12B': { present: 36, excused: 2, absent: 1 },
    '11C': { present: 30, excused: 1, absent: 2 },
}
