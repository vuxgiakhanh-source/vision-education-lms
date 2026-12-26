const assert = require('node:assert/strict')
const test = require('node:test')
const { destination, fileMatches, practiceMatches } = require('../src/components/layout/student/studentNoticeTargets.ts')

test('student tabs distinguish practice from exams and exclude read or unrelated notices', () => {
  const routes = [
    '/student-exams#exam-8', '/student-practice?source=teacher',
    '/student-schedule?date=2027-01-02', '/student-materials?week=8',
    '/student-dashboard#sessions', '/teacher-schedule', 'https://example.org/student-exams', null,
  ]
  const rows = routes.map(href => ({ topic: 'exams', href, is_read: false }))
  rows.push({ ...rows[0], is_read: true })
  assert.deepEqual(rows.flatMap(destination).map(item => item.path),
    ['/student-exams', '/student-practice', '/student-schedule', '/student-materials'])
})

test('practice titles can contain the same separator as the notification detail', () => {
  const row = { body: 'Đề số 4 · Xác suất · Mở trong Tự luyện, không có hạn nộp.' }
  assert.ok(practiceMatches(row, 'Đề số 4 · Xác suất'))
  assert.equal(practiceMatches(row, 'Đề số 4'), false)
})

test('match the correct lesson with or without a file extension, never guess a grouped file', () => {
  const row = { href: '/student-materials?week=8', body: 'Sơ đồ cây' }
  const file = { name: 'Sơ đồ cây.pptx', teaching_week: 8 }
  assert.ok(fileMatches(row, file))
  assert.ok(fileMatches({ ...row, body: file.name }, file))
  assert.equal(fileMatches(row, { ...file, teaching_week: 7 }), false)
  assert.equal(fileMatches({ ...row, body: 'Cô vừa đăng thêm nhiều tệp.' }, file), false)
})
