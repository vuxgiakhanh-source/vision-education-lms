const test = require('node:test')
const assert = require('node:assert/strict')
const ts = require('typescript')
const fs = require('node:fs')
const path = require('node:path')
const source = fs.readFileSync(path.join(__dirname, '../src/features/student/practice/practiceStatistics.ts'), 'utf8')
const api = {}
new Function('exports', ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
} }).outputText)(api)

test('weak types keep grade and lesson boundaries, ignore old checks and limit suggestions', () => {
    const base = { chapter: 'Hàm số', exercise_type: 'Dạng 1', checks: [[0, false], [30, true]] }
    const summary = [10, 11].flatMap(grade => ['A', 'B'].map(lesson => ({ ...base, grade, lesson })))
    summary[0].checks = [[0, true], [1, false]]
    const { chapters, suggestions } = api.practiceBreakdown(summary, 30)
    assert.equal(chapters.length, 2)
    assert.equal(chapters[0].checked, 2)
    assert.equal(chapters[0].types.length, 2)
    assert.equal(suggestions.length, 3)
    assert.ok(suggestions.every(item => !item.correct && item.wrong === 1))
})

test('teacher topics never masquerade as exercise types', () => {
    const item = { owner: 'teacher', chapter: 'C', lesson: 'L', topic: 'Revision', checks: [[0, false]] }
    assert.equal(api.practiceBreakdown([item], 7).suggestions.length, 0)
    assert.equal(api.practiceBreakdown([{ ...item, exercise_type: 'D' }], 7).suggestions[0].type, 'D')
})
