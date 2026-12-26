const assert = require('node:assert/strict')
const test = require('node:test')
const { destination, fileMatches, practiceMatches } = require('../src/components/layout/student/studentNoticeTargets.ts')
const { enqueueReads, finishReads, readBatchSize, readDelay } = require('../src/components/layout/student/studentNoticeQueue.ts')

test('retry only the failed batch and keep notices seen during the request', () => {
  const ids = Array.from({ length: 21 }, (_, i) => i + 1)
  let queue = enqueueReads(undefined, 7, ids)
  const sent = queue.ids.slice(0, readBatchSize)
  assert.equal(sent.length, 20)
  queue = enqueueReads(queue, 7, [20, 21, 22])
  queue = finishReads(queue, 7, sent, false)
  assert.deepEqual(queue.ids, [...ids, 22])
  assert.deepEqual(queue.ids.slice(0, readBatchSize), sent)
  queue = finishReads(queue, 7, sent, true)
  assert.deepEqual(queue, { uid: 7, ids: [21, 22], failures: 0 })
  assert.equal(finishReads(queue, 7, [21, 22], true), undefined)
})

test('stop automatic retries after repeated failures and resume on a new read', () => {
  let queue = enqueueReads(undefined, 7, [31])
  for (const delay of [100, 2000, 5000, 15000]) {
    assert.equal(readDelay(queue.failures), delay)
    queue = finishReads(queue, 7, [31], false)
  }
  assert.equal(readDelay(queue.failures), undefined)
  assert.deepEqual(enqueueReads(queue, 7, [32]), { uid: 7, ids: [31, 32], failures: 0 })
})

test('a late response cannot modify another account’s queue', () => {
  const old = enqueueReads(undefined, 7, [31])
  const current = enqueueReads(old, 8, [42])
  assert.deepEqual(current.ids, [42])
  assert.equal(finishReads(current, 7, [31], true), current)
  assert.equal(finishReads(current, 7, [31], false), current)
})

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
