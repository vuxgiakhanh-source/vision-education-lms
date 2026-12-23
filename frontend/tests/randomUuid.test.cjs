const test = require('node:test')
const assert = require('node:assert/strict')
const ts = require('typescript')
const src = require('node:fs').readFileSync(require.resolve('../src/lib/randomUuid.ts'), 'utf8')
const api = {}
new Function('exports', ts.transpile(src, { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }))(api)

test('uses native UUID or secure v4 fallback for API keys', () => {
    assert.equal(api.randomUuid({ randomUUID: () => 'native' }), 'native')
    const source = { getRandomValues: require('node:crypto').randomFillSync }
    const keys = new Set(Array.from({ length: 100 }, () => api.randomUuid(source)))
    assert.equal(keys.size, 100)
    for (const key of keys) assert.match(key, /^[a-f0-9]{8}-(?:[a-f0-9]{4}-)4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/)
})
