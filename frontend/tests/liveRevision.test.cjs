const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const ts = require('typescript')

test('new live connections resume after success, failure or the two-second limit', async () => {
    const source = fs.readFileSync(path.join(__dirname, '../src/lib/liveConnection.ts'), 'utf8')
    const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
    const api = {}
    let timeout
    new Function('exports', 'setTimeout', 'clearTimeout', code)(api, (fn, ms) => {
        assert.equal(ms, 2000)
        timeout = fn
    }, () => {})
    assert.equal(api.beforeLiveConnection(), undefined)
    for (const result of ['success', 'failure', 'timeout']) {
        let resolve, reject
        const work = api.prioritizeRequest(new Promise((yes, no) => { resolve = yes; reject = no }))
        const gate = api.beforeLiveConnection()
        assert.ok(gate instanceof Promise)
        if (result === 'failure') {
            reject(Error('cancelled'))
            await assert.rejects(work, /cancelled/)
        } else {
            if (result === 'timeout') {
                timeout()
                await gate
                assert.equal(api.beforeLiveConnection(), undefined)
            }
            resolve(7)
            assert.equal(await work, 7)
        }
        await gate
        assert.equal(api.beforeLiveConnection(), undefined)
    }
})

test('first SSE snapshot reconciles views without notifying, then reports genuine changes', async () => {
    const source = fs.readFileSync(path.join(__dirname, '../src/lib/useLiveRevision.ts'), 'utf8')
    const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
    let stream
    const effects = []
    const state = []
    const dependencies = []
    let slot = 0
    let effectSlot = 0
    const timers = new Map()
    let timerId = 0
    const react = {
        useEffect(effect, deps) {
            const i = effectSlot++
            if (dependencies[i]?.every((value, j) => Object.is(value, deps[j]))) return
            effects[i]?.()
            dependencies[i] = deps
            effects[i] = effect()
        },
        useState(initial) {
            const index = slot++
            if (!(index in state)) state[index] = initial
            return [state[index], setter => { state[index] = typeof setter === 'function' ? setter(state[index]) : setter }]
        },
    }
    const window = {
        addEventListener() {},
        removeEventListener() {},
        clearTimeout(id) { timers.delete(id) },
        setTimeout(callback, ms) { timers.set(++timerId, { callback, ms }); return timerId },
        clearInterval() {},
    }
    const document = { hidden: false, addEventListener() {}, removeEventListener() {} }
    let items = []
    let reads = 0
    const api = {
        async get(_path, { signal }) {
            if (_path === '/notifications') {
                reads++
                return { data: { items, unread: items.some(item => !item.is_read), more: false } }
            }
            assert.equal(_path, '/changes/stream')
            return { data: new ReadableStream({
                start(controller) {
                    stream = controller
                    signal.addEventListener('abort', () => {
                        if (controller.desiredSize > 0) controller.close()
                    })
                },
            }) }
        },
    }
    const exports = {}
    let now = 0
    new Function('exports', 'require', 'window', 'document', 'navigator', 'performance', code)(
        exports, key => key === 'react' ? react : key.endsWith('liveConnection')
            ? { beforeLiveConnection: () => undefined } : { authenticatedApi: api }, window, document, { onLine: true },
        { now: () => now },
    )
    const history = {}
    const view = fs.readFileSync(path.join(__dirname, '../src/components/layout/NotificationHistory.tsx'), 'utf8')
    const compiled = ts.transpileModule(view, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
    }).outputText
    new Function('exports', 'require', compiled)(history, key =>
        key === 'react' ? react : key.endsWith('useLiveRevision') ? exports : { authenticatedApi: api })
    function render() {
        slot = effectSlot = 0
        const revision = exports.useLiveRevision(true, 'exams', 'practice', 'personal', 'class_catalog')
        const bell = history.useNotificationHistory(1, {
            exams: ['Kỳ thi cập nhật', '/student-exams'], scores: ['Điểm', '/student-exams'],
        })
        return { revision, bell }
    }
    let previousExam
    async function publish(revision, notices = '0', extra = {}, expectedTimers = notices === '0' ? 0 : 1) {
        stream.enqueue(new TextEncoder().encode('data: ' + JSON.stringify({ exams: revision, notices, ...extra }) + '\n\n'))
        await new Promise(resolve => setImmediate(resolve))
        const delays = [...timers.values()].map(t => t.ms).filter(ms => ms < 500)
        if (revision !== previousExam) {
            assert.equal(delays.length, 2)
            assert.equal(delays[0], delays[1])
            assert.ok(delays[0] >= 0 && delays[0] < 25)
        } else assert.equal(delays.length, expectedTimers)
        previousExam = revision
        for (const [id, timer] of timers) {
            if (timer.ms > 500) continue
            timers.delete(id)
            timer.callback()
        }
        render()
        await new Promise(resolve => setImmediate(resolve))
        return render()
    }
    try {
        render()
        const baseline = await publish('10')
        assert.equal(baseline.revision, 1)
        assert.deepEqual(baseline.bell.data.items, [])
        items = [{ id: 7, topic: 'exams', is_read: false }]
        const updated = await publish('11')
        assert.equal(updated.revision, 2)
        assert.equal(updated.bell.unread, true)
        assert.deepEqual(updated.bell.data.items, items)
        const count = reads
        assert.equal((await publish('11')).bell.data.items.length, 1)
        assert.equal(reads, count)
        items = [{ ...items[0], is_read: true }]
        const read = await publish('11', '1')
        assert.equal(read.revision, 2)
        assert.equal(read.bell.unread, false)
        assert.deepEqual(read.bell.data.items, items)
        now = 60_000
        stream.close()
        await new Promise(resolve => setImmediate(resolve))
        const reconnect = [...timers.values()]
        assert.equal(reconnect.length, 1)
        assert.ok(reconnect[0].ms < 50)
        timers.clear()
        void reconnect[0].callback()
        await new Promise(resolve => setImmediate(resolve))
        assert.equal((await publish('12', '1')).revision, 3)
        assert.equal((await publish('12', '1', { classes: '1' }, 0)).revision, 3)
        assert.equal((await publish('12', '1', { classes: '2', personal: '1' }, 1)).revision, 4)
        assert.equal((await publish('12', '1', { classes: '3', personal: '1', class_catalog: '1' }, 1)).revision, 5)

        // One scheduled refresh per burst, even with both monitor and integrity updates.
        const monitorSlot = slot
        exports.useLiveRevision(true, 'monitor', 'exams', 'integrity')
        for (let i = 1; i <= 100; i++) {
            stream.enqueue(new TextEncoder().encode('data: ' + JSON.stringify({
                exams: '12', notices: '1', personal: '1', class_catalog: '1', monitor: i, integrity: i,
            }) + '\n\n'))
        }
        await new Promise(resolve => setImmediate(resolve))
        const pending = [...timers.values()].filter(timer => timer.ms === 1000)
        assert.equal(pending.length, 1)
        assert.equal(state[monitorSlot], 0)
        pending[0].callback()
        assert.equal(state[monitorSlot], 1)
    } finally {
        for (const cleanup of effects) cleanup?.()
    }
})
