const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const ts = require('typescript')

test('first SSE snapshot reconciles views without notifying, then reports genuine changes', async () => {
    const source = fs.readFileSync(path.join(__dirname, '../src/lib/useLiveRevision.ts'), 'utf8')
    const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
    let stream
    const effects = []
    const state = []
    const timers = new Map()
    let timerId = 0
    const react = {
        useEffect(effect) { effects.push(effect()) },
        useState(initial) {
            const index = state.push(initial) - 1
            return [initial, setter => { state[index] = setter(state[index]) }]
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
    const api = {
        async get(_path, { signal }) {
            return { data: new ReadableStream({
                start(controller) {
                    stream = controller
                    signal.addEventListener('abort', () => controller.close())
                },
            }) }
        },
    }
    const exports = {}
    new Function('exports', 'require', 'window', 'document', 'navigator', code)(
        exports, key => key === 'react' ? react : { authenticatedApi: api }, window, document, { onLine: true },
    )
    async function publish(revision) {
        stream.enqueue(new TextEncoder().encode('data: ' + JSON.stringify({ exams: revision }) + '\n\n'))
        await new Promise(resolve => setImmediate(resolve))
        for (const [id, timer] of timers) {
            if (timer.ms > 500) continue
            timers.delete(id)
            timer.callback()
        }
    }
    try {
        exports.useLiveRevision(true, 'exams')
        exports.useLiveNotices(true, { exams: ['Kỳ thi cập nhật', '/student-exams'] })
        await publish('10')
        assert.equal(state[0], 1)
        assert.deepEqual(state[1], [])
        await publish('11')
        assert.equal(state[0], 2)
        assert.deepEqual(state[1], ['exams'])
    } finally {
        for (const cleanup of effects) cleanup()
    }
})
