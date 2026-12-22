const test = require('node:test')
const assert = require('node:assert/strict')
const ts = require('typescript')
const fs = require('node:fs')
const path = require('node:path')
function loadRules(name) {
    const source = fs.readFileSync(path.join(__dirname, '../src/features/teacher/materials/components', name), 'utf8')
    const exports = {}
    new Function('exports', ts.transpileModule(source, { compilerOptions: {
        module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
    } }).outputText)(exports)
    return exports
}
const api = loadRules('questionMatrix.ts')
const { answerIssue, randomQuestions } = loadRules('questionSelection.ts')

test('both manual and matrix selection reject incomplete answers and count Unicode characters', () => {
    assert.ok(answerIssue({ answer: '   ' }))
    assert.ok(answerIssue({ answer: 'T-F-', options: { a: 'A' } }))
    assert.equal(answerIssue({ answer: 'A', options: { A: 'One' } }), '')
    assert.equal(answerIssue({ answer: '𝑥'.repeat(50) }), '')
    assert.ok(answerIssue({ answer: '𝑥'.repeat(51) }))
})

test('random selection preserves versions and leaves the bank in its original order', () => {
    const questions = Array.from({ length: 100 }, (_, version) => ({ id: String(version), version }))
    const original = structuredClone(questions)
    const selected = randomQuestions(questions, 100)
    assert.equal(new Set(selected.map(q => q.id)).size, 100)
    for (const q of selected) assert.deepEqual(q, original[Number(q.id)])
    assert.deepEqual(questions, original)
})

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
