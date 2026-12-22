const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const ts = require('typescript')

const source = fs.readFileSync(path.join(__dirname, '../src/features/student/exams/room/services/studentAttemptDraft.ts'), 'utf8')
const code = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
} }).outputText
const previous = { q: 'A' }
const sent = { q: 'B' }

function restore(version, answers, overrides = {}) {
    const api = {}
    let raw = JSON.stringify({ epoch: 1, version: 0, answers: sent, sent, previous })
    new Function('exports', 'sessionStorage', code)(api, {
        getItem: () => raw, removeItem: () => { raw = null },
    })
    const draft = api.readStudentAttemptDraft('attempt', {
        status: 'in_progress', write_epoch: 1, answers_version: version, answers, ...overrides,
    })
    return { draft, cleared: raw === null }
}

test('restore the last edit when only the earlier autosave reached the server', () => {
    assert.deepEqual(restore(0, {}).draft.previous, previous)
    const { draft } = restore(1, previous)
    assert.deepEqual(draft.answers, sent)
    assert.equal(draft.version, 1)
    assert.equal(draft.sent, null)
    assert.equal(draft.previous, undefined)
})

test('discard an acknowledged exit save in either delivery order', () => {
    for (const version of [1, 2]) {
        assert.deepEqual(restore(version, sent), { draft: null, cleared: true })
    }
})

test('never restore over unrelated changes, another writer or a closed attempt', () => {
    assert.equal(restore(1, { q: 'C' }).draft, null)
    assert.equal(restore(2, previous).draft, null)
    assert.equal(restore(3, sent).draft, null)
    assert.equal(restore(0, {}, { write_epoch: 2 }).draft, null)
    assert.equal(restore(0, {}, { takeover_required: true }).draft, null)
    assert.equal(restore(0, {}, { status: 'submitted' }).draft, null)
})
