const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const ts = require('typescript')
const axios = require('axios')

function services(get, post = assert.fail, crypto = globalThis.crypto) {
    let token = '1'
    const listeners = new Set()
    const timers = []
    const window = { setTimeout: fn => timers.push(fn), clearTimeout: () => {} }
    let live, connection
    function load(file) {
        const source = fs.readFileSync(path.join(__dirname, '../src/features/student', file), 'utf8')
        const code = ts.transpileModule(source, {
            compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
        }).outputText
        const exports = {}
        new Function('exports', 'require', 'window', 'globalThis', code)(exports, key => {
            if (key === 'axios') return axios
            if (key.endsWith('/liveConnection')) return connection
            if (key.endsWith('/studentLiveReads')) return live
            if (key.endsWith('/accessToken')) return {
                getAccessToken: () => token, tokenUserId: Number, subscribeAccessToken: fn => {
                    listeners.add(fn)
                    return () => listeners.delete(fn)
                },
            }
            if (key.endsWith('/lib/axios')) return { api: { get } }
            return { authenticatedApi: { get, post } }
        }, window, { crypto })
        return exports
    }
    connection = load('../../lib/liveConnection.ts')
    live = load('studentLiveReads.ts')
    return {
        ...live, ...load('exams/room/services/studentExamRoomService.ts'),
        beforeLiveConnection: connection.beforeLiveConnection,
        flush: () => timers.splice(0).forEach(fn => fn()),
        switchUser: () => { token = '2'; listeners.forEach(fn => fn()) },
    }
}

test('exam IDs work without randomUUID and reuse the device when storage is blocked', async () => {
    const devices = []
    let next = 0
    const api = services(assert.fail, async (_, body) => {
        devices.push(body.device_id)
        return { data: {} }
    }, { getRandomValues: bytes => bytes.fill(++next) })
    const { signal } = new AbortController()
    await api.startStudentExam(1, signal)
    await api.startStudentExam(1, signal)
    assert.deepEqual(devices, ['01'.repeat(16), '01'.repeat(16)])
    assert.equal(api.createExamClientId(), '02'.repeat(16))
    assert.equal(api.createExamClientId(), '03'.repeat(16))
})

test('exam IDs use native UUIDs when present and report unavailable randomness', () => {
    const native = services(assert.fail, assert.fail, { randomUUID: () => 'native-id' })
    assert.equal(native.createExamClientId(), 'native-id')
    const blocked = services(assert.fail, assert.fail, {})
    assert.throws(blocked.createExamClientId, blocked.ExamIdUnavailable)
})

test('one request keeps review, practice and ranking IDs independent', async () => {
    const parts = ['exams', 'leaderboard', 'statistics', 'papers', 'practice_attempt', 'history', 'notifications', 'materials']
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

test('lobby PDF opens only with the attempt key and falls back on a stale revision', async () => {
    const { gzipSync } = require('node:zlib')
    const raw = crypto.getRandomValues(new Uint8Array(32))
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt'])
    const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, gzipSync('%PDF-before'))
    const bytes = await new Blob([iv, encrypted]).arrayBuffer()
    for (const scenario of ['valid', 'changed', 'logout', 'no-key', 'late', 'failed', 'different-attempt']) {
        const calls = []
        const api = services(async (url, options) => {
            calls.push(url)
            if (url.endsWith('/lobby/pdf')) {
                if (scenario === 'failed') throw Error('offline')
                return { data: bytes }
            }
            assert.match(url, /paper-file$/)
            assert.equal(options.headers.Authorization, 'Bearer attempt')
            return { data: new Blob(['%PDF-current'], { type: 'application/pdf' }) }
        }, async (url, body) => {
            assert.equal(url, '/student/exams/7/start')
            assert.equal(body.has_lobby_pdf, !['late', 'logout', 'failed'].includes(scenario))
            const data = { attempt_id: 9 }
            if (body.has_lobby_pdf && scenario !== 'no-key') {
                data.lobby_pdf_key = Buffer.from(scenario === 'changed' ? new Uint8Array(32) : raw).toString('base64')
            }
            return { data }
        })
        let prepared = 0
        if (scenario !== 'late') api.preloadLobbyPdf(7, () => { prepared++ })
        await new Promise(resolve => setImmediate(resolve))
        assert.equal(prepared, ['late', 'failed'].includes(scenario) ? 0 : 1)
        if (scenario === 'logout') api.switchUser()
        const { signal } = new AbortController()
        const starting = api.startStudentExam(7, signal)
        assert.ok(api.beforeLiveConnection() instanceof Promise)
        const attempt = await starting
        assert.equal(api.beforeLiveConnection(), undefined)
        assert.equal('lobby_pdf_key' in attempt, false)
        const file = await api.loadStudentExamPdf(scenario === 'different-attempt' ? 10 : 9, 'attempt', signal, 7)
        assert.equal(await file.text(), scenario === 'valid' ? '%PDF-before' : '%PDF-current')
        assert.equal(calls.some(url => url.endsWith('/paper-file')), scenario !== 'valid')
    }
})

test('switching accounts during start or file download cancels delivery', async () => {
    const change = async () => {
        api.switchUser()
        return { data: new Blob(['%PDF'], { type: 'application/pdf' }) }
    }
    let api = services(change, change)
    const { signal } = new AbortController()
    await assert.rejects(api.startStudentExam(7, signal), axios.isCancel)
    assert.equal(api.beforeLiveConnection(), undefined)
    api = services(change)
    await assert.rejects(api.loadStudentExamPdf(9, 'attempt', signal, 7), axios.isCancel)
})
