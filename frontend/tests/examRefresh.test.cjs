const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const ts = require('typescript')

test('homework refresh uses the nearest server delay, rejects stale reads and stops when hidden', async () => {
    const source = fs.readFileSync(path.join(__dirname, '../src/features/student/exams/room/services/watchStudentExams.ts'), 'utf8')
    const code = ts.transpileModule(source, { compilerOptions: {
        module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
    } }).outputText
    const requests = []
    const timers = new Map()
    const window = Object.assign(new EventTarget(), {
        setTimeout(fn, delay) { timers.set(fn, delay); return fn },
        clearTimeout(fn) { timers.delete(fn) },
    })
    const document = new EventTarget()
    const service = { listStudentExams: signal => new Promise(resolve => requests.push({ signal, resolve })) }
    const api = {}
    new Function('exports', 'require', 'window', 'document', code)(api, () => service, window, document)
    const updates = []
    const stop = api.watchStudentExams('homework', rows => updates.push(rows), assert.fail)
    window.dispatchEvent(new Event('online'))
    assert.equal(requests[0].signal.aborted, true)
    const row = { kind: 'homework', next_change_ms: 800 }
    requests[1].resolve([{ kind: 'exam', next_change_ms: 20 }, row])
    requests[0].resolve([])
    await Promise.resolve()
    assert.deepEqual(updates, [[row]])
    const [delay] = timers.values()
    assert.ok(delay >= 800 && delay <= 950)
    document.hidden = true
    document.dispatchEvent(new Event('visibilitychange'))
    assert.equal(timers.size, 0)
    document.hidden = false
    document.dispatchEvent(new Event('visibilitychange'))
    requests[2].resolve([{ kind: 'homework', next_change_ms: null }])
    await Promise.resolve()
    assert.deepEqual([...timers.values()], [60000])
    stop()
    window.dispatchEvent(new Event('online'))
    assert.equal(requests.length, 3)
    assert.equal(timers.size, 0)
})
