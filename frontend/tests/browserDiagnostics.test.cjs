const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const ts = require('typescript')

test('diagnostics only sends categories, limits repeats and cleans listeners', async () => {
    const source = fs.readFileSync(path.join(__dirname, '../src/components/BrowserDiagnostics.tsx'), 'utf8')
    const code = ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText
    const window = Object.assign(new EventTarget(), { location: { pathname: '/student-exams/private-name' } })
    const requests = []
    let cleanup
    let token = 'test-session'
    const mock = {
        react: { useEffect: (effect) => (cleanup = effect()) },
        '../features/auth/session/accessToken': { getAccessToken: () => token },
        '../lib/config': { env: { API_URL: '/api/' } },
    }
    const mod = {}
    const send = async (url, options) => {
        requests.push([url, options.body])
        throw new Error('offline')
    }
    new Function('exports', 'require', 'window', 'fetch', 'console', code)(mod, (id) => mock[id], window, send, { warn() {} })
    mod.BrowserDiagnostics()
    const failure = Object.assign(new Event('error'), { error: new TypeError('private-token') })
    window.dispatchEvent(failure)
    window.dispatchEvent(failure)
    assert.deepEqual(requests, [['/api/client-errors', JSON.stringify({ kind: 'runtime', area: 'student', category: 'TypeError' })]])
    token = null
    window.dispatchEvent(new Event('vision-network'))
    cleanup()
    token = 'new-session'
    window.dispatchEvent(new Event('vision-timeout'))
    assert.equal(requests.length, 1)
})
