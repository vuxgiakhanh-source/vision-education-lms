const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const ts = require('typescript')
const axios = require('axios')

function services(get) {
    let token = '1'
    const timers = []
    const window = { setTimeout: fn => timers.push(fn) }
    let live
    function load(file) {
        const source = fs.readFileSync(path.join(__dirname, '../src/features/student', file), 'utf8')
        const code = ts.transpileModule(source, {
            compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
        }).outputText
        const exports = {}
        new Function('exports', 'require', 'window', code)(exports, key => {
            if (key === 'axios') return axios
            if (key.endsWith('/studentLiveReads')) return live
            if (key.endsWith('/accessToken')) return {
                getAccessToken: () => token, tokenUserId: Number, subscribeAccessToken: () => () => {},
            }
            if (key.endsWith('/lib/axios')) return { api: { get } }
            return { authenticatedApi: { get } }
        }, window)
        return exports
    }
    live = load('studentLiveReads.ts')
    return {
        ...live, ...load('exams/room/services/studentExamRoomService.ts'),
        flush: () => timers.splice(0).forEach(fn => fn()),
        switchUser: () => { token = '2' },
    }
}

test('one request keeps review, practice and ranking IDs independent', async () => {
    const parts = ['exams', 'leaderboard', 'statistics', 'papers', 'practice_attempt', 'history', 'notifications']
    let calls = 0
    const api = services(async (url, { params }) => {
        calls++
        assert.equal(url, '/student/live-reads')
        assert.deepEqual(params.getAll('part'), [...parts, 'review_pdf'])
        assert.deepEqual(['exam_id', 'attempt_id', 'review_exam_id', 'review_attempt_id'].map(k => params.get(k)),
            ['7', '9', '11', '12'])
        return { data: { ...Object.fromEntries(parts.map(k => [k, k])), review_pdf: btoa('%PDF-1.7') } }
    })
    const options = { leaderboard: { exam_id: '7' }, practice_attempt: { attempt_id: 9 } }
    const jobs = parts.map(k => api.readStudentLive(k, assert.fail, undefined, options[k]))
    jobs.push(api.loadStudentReviewPdf(11, 12, new AbortController().signal))
    api.flush()
    const results = await Promise.all(jobs)
    const pdf = results.pop()
    assert.equal(pdf.type, 'application/pdf')
    assert.equal(await pdf.text(), '%PDF-1.7')
    assert.deepEqual(results, parts)
    assert.equal(calls, 1)
})

test('omitted PDF falls back to the authorized file route without repeating the bell', async () => {
    const calls = []
    const api = services(async (url, { params }) => {
        calls.push(url)
        if (url === '/student/live-reads') return { data: { notifications: { unread: true } } }
        assert.equal(params.attempt_id, 12)
        return { data: new Blob(['large'], { type: 'application/pdf' }) }
    })
    const bell = api.readStudentLive('notifications', assert.fail)
    const pdf = api.loadStudentReviewPdf(11, 12, new AbortController().signal)
    api.flush()
    assert.equal((await bell).unread, true)
    assert.equal(await (await pdf).text(), 'large')
    assert.deepEqual(calls, ['/student/live-reads', '/student/exams/11/review/paper-file'])
})

test('large cold PDF starts before the JSON flush and reuse needs a fresh authorized digest', async () => {
    const file = new Blob([new Uint8Array(80000)], { type: 'application/pdf' })
    let digest = require('node:crypto').createHash('sha256').update(new Uint8Array(file.size)).digest('hex')
    const calls = []
    const api = services(async (url, { params }) => {
        calls.push(url)
        if (url !== '/student/live-reads') return { data: file }
        assert.equal(params.get('review_attempt_id'), '12')
        assert.ok(params.getAll('part').includes('review_pdf_sha256'))
        return { data: { review_pdf_sha256: digest } }
    })
    const load = () => api.loadStudentReviewPdf(11, 12, new AbortController().signal, file.size)
    const path = '/student/exams/11/review/paper-file'
    const first = load()
    assert.deepEqual(calls, [path])
    await first
    const again = load()
    api.flush()
    assert.equal(await again, file)
    assert.deepEqual(calls, [path, '/student/live-reads'])
    digest = '0'.repeat(64)
    const changed = load()
    api.flush()
    await changed
    assert.deepEqual(calls.slice(-2), ['/student/live-reads', path])
    api.switchUser()
    await load()
    assert.equal(calls.length, 5)
    assert.equal(calls.at(-1), path)
})

test('direct exam and review PDF downloads allow slow transfers and remain cancellable', async () => {
    const signal = new AbortController().signal
    const api = services(async (url, config) => {
        assert.match(url, /paper-file$/)
        assert.equal(config.timeout, 60000)
        assert.equal(config.signal, signal)
        return { data: new Blob(['pdf'], { type: 'application/pdf' }) }
    })
    await api.loadStudentExamPdf(12, 'attempt', signal)
    await api.loadStudentReviewPdf(11, 13, signal, 80000)
})

test('a missing permission never returns the file from the exam attempt', async () => {
    const api = services(async url => {
        if (url.includes('/attempts/')) return { data: new Blob([new Uint8Array(80000)], { type: 'application/pdf' }) }
        if (url === '/student/live-reads') return { data: {} }
        throw new Error('not authorized')
    })
    const signal = new AbortController().signal
    await api.loadStudentExamPdf(12, 'attempt', signal)
    const denied = api.loadStudentReviewPdf(11, 12, signal, 80000)
    api.flush()
    await assert.rejects(denied, /not authorized/)
})

test('a changed account cannot receive pending data or start a fallback', async () => {
    const api = services(async () => {
        api.switchUser()
        return { data: { notifications: { unread: true } } }
    })
    const jobs = ['notifications', 'review_pdf'].map(k => api.readStudentLive(k, assert.fail))
    api.flush()
    await Promise.all(jobs.map(job => assert.rejects(job, axios.isCancel)))
})
