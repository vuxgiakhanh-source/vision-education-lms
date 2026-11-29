export const classroom = {
  name: 'Toán 12A',
  teacher: 'Lưu Hạnh',
  studentCount: 35,
}

export const homework = [
  { title: 'Bài tập Chương 1 – Hàm số', subtitle: 'Dạng 1, 2, 3', due: '24/11, 23:59', status: 'Cần nộp', tone: 'red' },
  { title: 'Bài tập Chương 2 – Đạo hàm', subtitle: 'Bài 1 → Bài 5', due: '26/11, 23:59', status: 'Đến hạn', tone: 'amber' },
  { title: 'Ôn tập giữa chương', subtitle: 'Tổng hợp kiến thức', due: '30/11, 23:59', status: 'Chưa nộp', tone: 'neutral' },
] as const

export const documents = [
  { title: 'Tóm tắt Chương 1 – Hàm số.pdf', type: 'PDF', meta: '2.4 MB · Cập nhật 20/11', note: 'Ôn lại tập xác định, tính đơn điệu và cách đọc đồ thị hàm số.' },
  { title: 'Bài tập rèn luyện – Đạo hàm.docx', type: 'DOCX', meta: '1.8 MB · Cập nhật 18/11', note: 'Tính đạo hàm, viết phương trình tiếp tuyến rồi khảo sát tính đơn điệu.', practiceHref: '/student-exams/practice/dao-ham' },
  { title: 'Ứng dụng đạo hàm.pptx', type: 'PPTX', meta: '3.1 MB · Cập nhật 17/11', note: 'Dùng dấu của đạo hàm để lập bảng biến thiên và tìm cực trị.' },
] as const

export const lesson = {
  title: 'Ứng dụng đạo hàm',
  day: 'T6',
  date: '21/11',
  time: '07:30 – 10:30',
  room: 'Phòng A204',
  shift: 'Ca sáng',
}

export const classroomSearch = [
  { title: classroom.name, panel: 'overview' },
  { title: lesson.title + ' · Buổi học', panel: 'sessions' },
  ...homework.map(item => ({ title: item.title, panel: 'homework' })),
  ...documents.map(item => ({ title: item.title, panel: 'materials' })),
]
