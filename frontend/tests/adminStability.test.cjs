const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const ts = require('typescript')
const tick = () => new Promise(resolve => setImmediate(resolve))

function harness(file, get) {
    const source = fs.readFileSync(path.join(__dirname, '../src/features/admin/services', file + '.ts'), 'utf8')
    const code = ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText
    let state, effect
    const window = Object.assign(new EventTarget(), {
        setTimeout: (fn, ms) => setTimeout(fn, ms).unref(),
        clearTimeout,
    })
    const document = new EventTarget()
    const navigator = { onLine: true }
    const api = { get }
    const deps = {
        react: {
            useState: () => [state, next => { state = typeof next === 'function' ? next(state) : next }],
            useEffect: fn => { effect = fn },
        },
        axios: { isAxiosError: e => !!e.response },
        '../../auth/session/authenticatedApi': { authenticatedApi: api },
        './workspace': {useScreenCache:()=>null},
        './admin': { adminApi: api, message: () => 'failed' },
    }
    const mod = {}
    new Function('exports', 'require', 'window', 'document', 'navigator', code)(
        mod, id => deps[id], window, document, navigator
    )
    return { mod, window, navigator, mount: () => effect() }
}

test('admin access refresh preserves the mounted workspace on transient failure only', async t => {
    let status = 200
    const h = harness('admin', async () => {
        if (status !== 200) throw Object.assign(new Error(), { response: { status } })
        return { data: { root: true } }
    })
    const read = () => h.mod.useRead('/admin/access', 0, true)
    read()
    t.after(h.mount())
    await tick()
    const access = read().data
    assert.equal(access.root, true)
    for (status of [502, 200, 403]) {
        h.window.dispatchEvent(new Event('online'))
        await tick()
        assert.deepEqual(read().data, status === 403 ? undefined : access)
        assert.equal(Boolean(read().error), status !== 200)
    }
})

test('overview keeps the last snapshot across filter delay and offline, clears on revocation', async t => {
    let push
    const h = harness('useMonitor', async () => ({
        headers: { 'content-type': 'text/event-stream' },
        data: new ReadableStream({ start(controller) {
            push = event => controller.enqueue(new TextEncoder().encode('data: ' + event + '\n\n'))
        } }),
    }))
    const read = (key = 'days=1') => h.mod.useMonitor(key, 0, key)
    read()
    t.after(h.mount())
    await tick()
    push(JSON.stringify({ summary: { online: 27 } }))
    await tick()
    assert.equal(read('days=7').summary.online, 27)
    assert.equal(read('days=7').live, false)
    h.navigator.onLine = false
    h.window.dispatchEvent(new Event('offline'))
    assert.equal(read().summary.online, 27)
    assert.equal(read().live, false)
    h.navigator.onLine = true
    h.window.dispatchEvent(new Event('online'))
    await tick()
    push(JSON.stringify({ summary: { online: 28 } }))
    await tick()
    assert.equal(read().summary.online, 28)
    push('revoked')
    await tick()
    assert.equal(read().summary, undefined)
})
