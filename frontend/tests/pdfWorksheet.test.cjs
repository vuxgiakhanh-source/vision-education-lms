const test = require('node:test')
const assert = require('node:assert/strict')
const ts = require('typescript')
const fs = require('node:fs')
const path = require('node:path')

// Chỉ thử các hàm thuần của phiếu PDF; phần chấm điểm và đọc form thay bằng bản giả.
function loadParts() {
    const source = fs.readFileSync(path.join(__dirname, '../src/features/teacher/exams/imports/review/pdf/pdfWorksheetParts.ts'), 'utf8')
    const exports = {}
    const stubs = {
        '../reviewScoring': { reviewPartScore: () => ({}) },
        './components/TeacherPdfWorksheet': { readPdfWorksheetQuestions: () => [] },
    }
    new Function('exports', 'require', ts.transpileModule(source, { compilerOptions: {
        module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
    } }).outputText)(exports, name => stubs[name] ?? {})
    return exports
}
const { withMissingQuestions, canUseSuggestions, restoreWorksheetParts } = loadParts()

test('a question the reader missed is added back so the sheet matches the printed numbers', () => {
    assert.deepEqual(withMissingQuestions([1, 2, 4, 5]), { numbers: [1, 2, 3, 4, 5], sources: [0, 1, null, 2, 3], missing: [3] })
    assert.deepEqual(withMissingQuestions([1, 5]).missing, [2, 3, 4])
})

test('large gaps, repeats and renumbering are left for the teacher to fix', () => {
    assert.deepEqual(withMissingQuestions([1, 6]).numbers, [1, 6])
    // Hai đề trong một PDF: đề sau đánh lại từ câu 1.
    assert.deepEqual(withMissingQuestions([1, 2, 3, 1, 2]), { numbers: [1, 2, 3, 1, 2], sources: [0, 1, 2, 3, 4], missing: [] })
    assert.deepEqual(withMissingQuestions([2, 2]).missing, [])
})

test('suggestions stay off when the sheet would pass the part or question limits', () => {
    assert.equal(canUseSuggestions([]), false)
    assert.equal(canUseSuggestions([{ id: 1, count: 12 }]), true)
    assert.equal(canUseSuggestions([{ id: 1, count: 201 }]), false)
    assert.equal(canUseSuggestions(Array.from({ length: 21 }, (_, id) => ({ id, count: 1 }))), false)
    assert.equal(canUseSuggestions([{ id: 1, count: 200 }, { id: 2, count: 101 }]), false)
})

test('a saved sheet restores its printed numbers and true/false answers', () => {
    const [part] = restoreWorksheetParts({
        sections: [{ questions: [
            { id: 'q1', number: 7, type: 'true_false', statements: ['a', 'b'], page: 2, top: 0.4 },
            { id: 'q2', number: 9, type: 'true_false', statements: ['a', 'b'] },
        ] }],
        answers: { q1: { a: true, b: false } },
    })
    assert.deepEqual(part.numbers, [7, 9])
    assert.deepEqual(part.source, { page: 2, top: 0.4 })
    assert.deepEqual(part.answers, [['Đúng', 'Sai'], ['', '']])
})
