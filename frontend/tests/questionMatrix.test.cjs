const test = require('node:test')
const assert = require('node:assert/strict')
const ts = require('typescript')
const fs = require('node:fs')
const path = require('node:path')
const source = fs.readFileSync(path.join(__dirname, '../src/features/teacher/materials/components/questionMatrix.ts'), 'utf8')
const api = {}
new Function('exports', ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
} }).outputText)(api)

test('reserve scarce questions even when the broad chapter comes first', () => {
    const { result } = api.matchMatrix([{ count: 2, ids: ['a', 'b', 'c'] }, { count: 1, ids: ['a'] }])
    assert.equal(result[2], 'a')
    assert.equal(new Set(result).size, 3)
})
test('overlapping rows never return duplicates or a partial draw', () => {
    assert.deepEqual(api.matchMatrix([{ count: 1, ids: ['a'] }, { count: 1, ids: ['a'] }]),
        { failed: 1, result: [] })
    assert.equal(api.matchMatrix([{ count: 1, ids: [] }]).failed, 0)
})
test('100 questions with overlapping constraints keep requested order', () => {
    const ids = Array.from({ length: 100 }, (_, i) => String(i))
    const { result } = api.matchMatrix(ids.map((_, i) => ({ count: 1, ids: ids.slice(0, 100 - i) })))
    assert.deepEqual(result, ids.reverse())
})
