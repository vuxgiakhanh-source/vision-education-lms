export const studentNames = [
  'Nguyễn Minh Anh', 'Trần Hoàng An', 'Phạm Gia Bảo', 'Lê Khánh Chi', 'Đỗ Minh Đức', 'Vũ Ngọc Hà',
  'Bùi Thanh Hằng', 'Hoàng Quang Hải', 'Nguyễn Khánh Hân', 'Trần Gia Huy', 'Lê Quốc Hưng', 'Phan Tuấn Kiệt',
  'Võ Nhật Linh', 'Đặng Thảo Ly', 'Nguyễn Hà My', 'Trương Ngọc Mai', 'Phạm Đức Minh', 'Lý Bảo Nam',
  'Trần Phương Nga', 'Vũ Hoàng Ngân', 'Đỗ Hồng Nhung', 'Lê Thảo Nhi', 'Hoàng Minh Phúc', 'Ngô Lan Phương',
  'Bùi Nhật Quang', 'Phan Minh Quân', 'Trần Thanh Tâm', 'Nguyễn Thu Thảo', 'Võ Minh Thư', 'Đặng Tuấn Thành',
  'Trương Ngọc Trâm', 'Phạm Đức Trung', 'Lý Anh Tú', 'Ngô Hải Yến', 'Bùi Hoàng Yến',
]

export const classroom = {
  name: 'Toán 12A',
  teacher: 'Lưu Hạnh',
  assistant: 'Trần Minh Anh',
  studentCount: studentNames.length,
}

export const homework = [
  { week: 16, title: 'Bài tập Chương 1 – Hàm số', subtitle: 'Dạng 1, 2, 3', due: '24/11, 23:59', status: 'overdue' },
  { week: 17, title: 'Bài tập Chương 2 – Đạo hàm', subtitle: 'Bài 1 → Bài 5', due: '26/11, 23:59', status: 'due-soon' },
  { week: 17, title: 'Ôn tập giữa chương', subtitle: 'Tổng hợp kiến thức', due: '30/11, 23:59', status: 'pending' },
] as const

export const documents = [
  { sessionId: 'tuan-16', title: 'Tóm tắt Chương 1 – Hàm số.pdf', type: 'PDF', meta: '2.4 MB · Cập nhật 20/11', note: 'Ôn lại tập xác định, tính đơn điệu và cách đọc đồ thị hàm số.' },
  { sessionId: 'tuan-15', title: 'Bài tập rèn luyện – Đạo hàm.docx', type: 'DOCX', meta: '1.8 MB · Cập nhật 18/11', note: 'Tính đạo hàm, viết phương trình tiếp tuyến rồi khảo sát tính đơn điệu.', practiceHref: '/student-practice/dao-ham' },
  { sessionId: 'tuan-17', title: 'Ứng dụng đạo hàm.pptx', type: 'PPTX', meta: '3.1 MB · Cập nhật 17/11', note: 'Dùng dấu của đạo hàm để lập bảng biến thiên và tìm cực trị.' },
] as const

export const upcomingClassSession = {
  id: 'tuan-17',
  week: 17,
  title: 'Ứng dụng đạo hàm',
  day: 'T6',
  date: '21/11',
  time: '07:30 – 10:30',
  shift: 'Ca sáng',
}

const pastClassSessions = ([
  [16, '14/11', 'Khảo sát hàm số'],
  [15, '07/11', 'Tính đơn điệu của hàm số'],
  [14, '31/10', 'Xét dấu đạo hàm'],
  [13, '24/10', 'Luyện tập đạo hàm'],
  [12, '17/10', 'Đạo hàm cấp hai'],
  [11, '10/10', 'Phương trình tiếp tuyến'],
  [10, '03/10', 'Đạo hàm hàm số lượng giác'],
  [9, '26/09', 'Đạo hàm hàm số mũ và logarit'],
  [8, '19/09', 'Đạo hàm hàm hợp'],
  [7, '12/09', 'Quy tắc tính đạo hàm'],
  [6, '05/09', 'Đạo hàm tại một điểm'],
  [5, '29/08', 'Hàm số liên tục'],
  [4, '22/08', 'Giới hạn hàm số'],
  [3, '15/08', 'Đọc đồ thị và bảng biến thiên'],
  [2, '08/08', 'Hàm số chẵn và hàm số lẻ'],
  [1, '01/08', 'Tập xác định của hàm số'],
] as const).map(([week, date, title]) => ({
  id: `tuan-${week}`,
  week,
  title,
  date,
  time: '07:30 – 10:30',
}))

export const classSessions = [upcomingClassSession, ...pastClassSessions]

export function weeklyHomeworkPanel(week: number) {
  return `sessions/tuan-${week}/bai-tap`
}

export const classroomSearch = [
  { title: classroom.name, panel: 'overview' },
  ...classSessions.map(item => ({ title: item.title + ' · Buổi học', panel: 'sessions/' + item.id })),
  ...homework.map(item => ({ title: item.title, panel: weeklyHomeworkPanel(item.week) })),
  ...documents.map(item => ({ title: item.title, panel: 'sessions/' + item.sessionId + '/tai-lieu' })),
]

export const dashboardHeader = {
  items: classroomSearch,
  notice: homework.length ? {
    text: 'Hạn nộp Bài tập Chương 1 vào 24/11.',
    panel: weeklyHomeworkPanel(homework[0].week),
  } : undefined,
}
